import { describe, expect, it, vi } from "vitest";

import type { HelperClient, HelperProgress, HelperUpdateResult, ProgressListener } from "./helper";
import { createRelayedHelper, createUpdateRelay } from "./relay";
import { FakePort } from "./testing";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function controllableHelper() {
  let listener: ProgressListener = () => undefined;
  let finish: (result: HelperUpdateResult) => void = () => undefined;
  let fail: (error: unknown) => void = () => undefined;
  const requestUpdate = vi.fn(
    (_version: string, onProgress: ProgressListener) =>
      new Promise<HelperUpdateResult>((resolve, reject) => {
        listener = onProgress;
        finish = resolve;
        fail = reject;
      }),
  );
  const helper: HelperClient = {
    status: () => Promise.resolve({ kind: "not-installed" }),
    requestUpdate,
  };
  return {
    helper,
    requestUpdate,
    progress: (p: HelperProgress) => {
      listener(p);
    },
    finish: (r: HelperUpdateResult) => {
      finish(r);
    },
    fail: (e: unknown) => {
      fail(e);
    },
  };
}

describe("createUpdateRelay", () => {
  it("runs the update, relays progress, and reloads after done", async () => {
    const h = controllableHelper();
    const reload = vi.fn();
    const serve = createUpdateRelay(h.helper, reload);
    const port = new FakePort();
    serve(port);
    port.reply({ type: "update", version: "1.1.0" });
    expect(h.requestUpdate).toHaveBeenCalledWith("1.1.0", expect.any(Function));
    h.progress({ stage: "verifying" });
    h.finish({ ok: true, version: "1.1.0" });
    await flush();
    expect(port.posted).toEqual([
      { type: "progress", progress: { stage: "verifying" } },
      { type: "result", result: { ok: true, version: "1.1.0" } },
    ]);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("ignores unknown messages", () => {
    const h = controllableHelper();
    const serve = createUpdateRelay(h.helper, vi.fn());
    const port = new FakePort();
    serve(port);
    port.reply({ type: "other" });
    expect(h.requestUpdate).not.toHaveBeenCalled();
  });

  it("lets a second popup join the running update", async () => {
    const h = controllableHelper();
    const serve = createUpdateRelay(h.helper, vi.fn());
    const first = new FakePort();
    const second = new FakePort();
    const third = new FakePort();
    serve(first);
    serve(second);
    serve(third);
    first.reply({ type: "update", version: "1.1.0" });
    third.reply({ type: "update", version: "1.1.0" });
    h.progress({ stage: "installing" });
    second.reply({ type: "update", version: "1.1.0" });
    expect(h.requestUpdate).toHaveBeenCalledOnce();
    expect(second.posted).toEqual([{ type: "progress", progress: { stage: "installing" } }]);
    expect(third.posted).toEqual([{ type: "progress", progress: { stage: "installing" } }]);
    h.finish({ ok: false, code: "network", message: "offline" });
    await flush();
    expect(first.posted.at(-1)).toEqual({
      type: "result",
      result: { ok: false, code: "network", message: "offline" },
    });
  });

  it("keeps going when the popup closes, and reloads", async () => {
    const h = controllableHelper();
    const reload = vi.fn();
    const serve = createUpdateRelay(h.helper, reload);
    const port = new FakePort();
    serve(port);
    port.reply({ type: "update", version: "1.1.0" });
    port.drop();
    h.progress({ stage: "verifying" });
    h.finish({ ok: true, version: "1.1.0" });
    await flush();
    expect(port.posted).toEqual([]);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("survives posting to a dead port", async () => {
    const h = controllableHelper();
    const reload = vi.fn();
    const serve = createUpdateRelay(h.helper, reload);
    const port = new FakePort();
    serve(port);
    port.reply({ type: "update", version: "1.1.0" });
    port.disconnect();
    h.progress({ stage: "verifying" });
    h.finish({ ok: true, version: "1.1.0" });
    await flush();
    expect(reload).toHaveBeenCalledOnce();
  });

  it("turns a thrown helper error into a result", async () => {
    const h = controllableHelper();
    const reload = vi.fn();
    const serve = createUpdateRelay(h.helper, reload);
    const port = new FakePort();
    serve(port);
    port.reply({ type: "update", version: "1.1.0" });
    h.fail(new Error("boom"));
    await flush();
    expect(port.posted).toEqual([
      { type: "result", result: { ok: false, code: "internal", message: "boom" } },
    ]);
    expect(reload).not.toHaveBeenCalled();

    port.reply({ type: "update", version: "1.1.0" });
    h.fail("raw");
    await flush();
    expect(port.posted.at(-1)).toEqual({
      type: "result",
      result: { ok: false, code: "internal", message: "raw" },
    });
  });
});

describe("createRelayedHelper", () => {
  function setup() {
    const port = new FakePort();
    const status = vi.fn(() => Promise.resolve({ kind: "not-installed" as const }));
    const helper = createRelayedHelper(status, () => port);
    return { port, status, helper };
  }

  it("passes status through", async () => {
    const { helper, status } = setup();
    await expect(helper.status()).resolves.toEqual({ kind: "not-installed" });
    expect(status).toHaveBeenCalledOnce();
  });

  it("relays progress and the result", async () => {
    const { helper, port } = setup();
    const seen: HelperProgress[] = [];
    const result = helper.requestUpdate("1.1.0", (p) => seen.push(p));
    expect(port.posted).toEqual([{ type: "update", version: "1.1.0" }]);
    port.reply({ type: "bogus" });
    port.reply({ type: "progress", progress: { stage: "downloading", received: 1, total: 2 } });
    port.reply({ type: "result", result: { ok: true, version: "1.1.0" } });
    port.drop();
    await expect(result).resolves.toEqual({ ok: true, version: "1.1.0" });
    expect(seen).toEqual([{ stage: "downloading", received: 1, total: 2 }]);
    expect(port.disconnected).toBe(true);
  });

  it("fails when the background goes away", async () => {
    const { helper, port } = setup();
    const result = helper.requestUpdate("1.1.0", () => undefined);
    port.drop();
    await expect(result).resolves.toEqual({
      ok: false,
      code: "disconnected",
      message: "The background update stopped.",
    });
  });

  it("fails when connect throws", async () => {
    const failing = createRelayedHelper(
      () => Promise.resolve({ kind: "not-installed" }),
      () => {
        throw new Error("no worker");
      },
    );
    await expect(failing.requestUpdate("1.1.0", () => undefined)).resolves.toEqual({
      ok: false,
      code: "connect",
      message: "no worker",
    });
    const raw = createRelayedHelper(
      () => Promise.resolve({ kind: "not-installed" }),
      () => {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw "raw";
      },
    );
    await expect(raw.requestUpdate("1.1.0", () => undefined)).resolves.toMatchObject({
      message: "raw",
    });
  });
});
