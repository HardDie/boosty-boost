import { afterEach, describe, expect, it, vi } from "vitest";

import type { HelperProgress } from "./helper";
import { createNativeHelper, HOST_NAME, HOST_NOT_FOUND, PING_TIMEOUT_MS } from "./native";
import { FakePort } from "./testing";

function setup(pingTimeoutMs?: number) {
  const ports: FakePort[] = [];
  const connect = vi.fn((host: string) => {
    expect(host).toBe(HOST_NAME);
    const port = new FakePort();
    ports.push(port);
    return port;
  });
  const helper = createNativeHelper({
    connect,
    ...(pingTimeoutMs === undefined ? {} : { pingTimeoutMs }),
  });
  const port = (): FakePort => {
    const last = ports.at(-1);
    if (last === undefined) {
      throw new Error("no port");
    }
    return last;
  };
  return { helper, connect, port };
}

const pong = {
  protocol: 1,
  id: "1",
  type: "pong",
  version: "0.2.0",
  extensionDir: "C:\\ext",
  installedVersion: "0.1.0",
};

afterEach(() => {
  vi.useRealTimers();
});

describe("status", () => {
  it("is available after a pong", async () => {
    const { helper, port } = setup();
    const status = helper.status();
    expect(port().posted).toEqual([{ protocol: 1, id: "1", type: "ping" }]);
    port().reply(pong);
    await expect(status).resolves.toEqual({
      kind: "available",
      version: "0.2.0",
      installedVersion: "0.1.0",
      extensionDir: "C:\\ext",
    });
    expect(port().disconnected).toBe(true);
  });

  it("is not installed when Chrome cannot find the host", async () => {
    const { helper, port } = setup();
    const status = helper.status();
    port().drop(HOST_NOT_FOUND);
    await expect(status).resolves.toEqual({ kind: "not-installed" });
  });

  it("reports a config error", async () => {
    const { helper, port } = setup();
    const status = helper.status();
    port().reply({ protocol: 1, id: "1", type: "error", code: "config", message: "no file" });
    await expect(status).resolves.toEqual({ kind: "config", message: "no file" });
  });

  it("reports other helper errors", async () => {
    const { helper, port } = setup();
    const status = helper.status();
    port().reply({ protocol: 1, type: "error", code: "internal", message: "boom" });
    await expect(status).resolves.toEqual({ kind: "error", message: "boom" });
  });

  it("reports other disconnects", async () => {
    const { helper, port } = setup();
    const first = helper.status();
    port().drop("Native host has exited.");
    await expect(first).resolves.toEqual({ kind: "error", message: "Native host has exited." });

    const second = helper.status();
    port().drop();
    await expect(second).resolves.toEqual({
      kind: "error",
      message: "The helper closed the connection.",
    });
  });

  it("ignores replies for other requests and stray stages", async () => {
    const { helper, port } = setup();
    const status = helper.status();
    port().reply({ ...pong, id: "99" });
    port().reply({ protocol: 1, id: "1", type: "progress", stage: "verifying" });
    port().reply({ protocol: 1, id: "1", type: "done", version: "1.0.0" });
    port().reply(pong);
    await expect(status).resolves.toMatchObject({ kind: "available" });
  });

  it("rejects messages of another protocol", async () => {
    const { helper, port } = setup();
    const status = helper.status();
    port().reply({ ...pong, protocol: 2 });
    await expect(status).resolves.toEqual({
      kind: "error",
      message: "Unexpected message from the helper.",
    });
  });

  it("times out when the helper is silent", async () => {
    vi.useFakeTimers();
    const { helper, port } = setup();
    const status = helper.status();
    vi.advanceTimersByTime(PING_TIMEOUT_MS);
    await expect(status).resolves.toEqual({
      kind: "error",
      message: "The helper did not answer in 5 s.",
    });
    expect(port().disconnected).toBe(true);
  });

  it("uses a custom timeout", async () => {
    vi.useFakeTimers();
    const { helper } = setup(1500);
    const status = helper.status();
    vi.advanceTimersByTime(1500);
    await expect(status).resolves.toEqual({
      kind: "error",
      message: "The helper did not answer in 1.5 s.",
    });
  });

  it("reports a connect that throws", async () => {
    const helper = createNativeHelper({
      connect: () => {
        throw new Error("no permission");
      },
    });
    await expect(helper.status()).resolves.toEqual({ kind: "error", message: "no permission" });
  });

  it("stringifies non-Error throws", async () => {
    const helper = createNativeHelper({
      connect: () => {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw "nope";
      },
    });
    await expect(helper.status()).resolves.toEqual({ kind: "error", message: "nope" });
  });
});

describe("requestUpdate", () => {
  it("streams progress and resolves on done", async () => {
    const { helper, port } = setup();
    const seen: HelperProgress[] = [];
    const result = helper.requestUpdate("1.1.0", (p) => seen.push(p));
    expect(port().posted).toEqual([{ protocol: 1, id: "1", type: "update", version: "1.1.0" }]);
    port().reply({ protocol: 1, id: "1", type: "progress", stage: "downloading", total: 100 });
    port().reply({
      protocol: 1,
      id: "1",
      type: "progress",
      stage: "downloading",
      received: 50,
      total: 100,
    });
    port().reply({ protocol: 1, id: "1", type: "progress", stage: "verifying" });
    port().reply({ protocol: 1, id: "1", type: "progress", stage: "installing" });
    port().reply(pong);
    port().reply({ protocol: 1, id: "1", type: "done", version: "1.1.0" });
    await expect(result).resolves.toEqual({ ok: true, version: "1.1.0" });
    expect(seen).toEqual([
      { stage: "downloading", received: 0, total: 100 },
      { stage: "downloading", received: 50, total: 100 },
      { stage: "verifying" },
      { stage: "installing" },
    ]);
    expect(port().disconnected).toBe(true);
  });

  it("returns helper errors with their code", async () => {
    const { helper, port } = setup();
    const result = helper.requestUpdate("1.1.0", () => undefined);
    port().reply({ protocol: 1, id: "1", type: "error", code: "checksum", message: "mismatch" });
    await expect(result).resolves.toEqual({ ok: false, code: "checksum", message: "mismatch" });
  });

  it("fails when the host disappears mid-update", async () => {
    const { helper, port } = setup();
    const result = helper.requestUpdate("1.1.0", () => undefined);
    port().drop("Native host has exited.");
    await expect(result).resolves.toEqual({
      ok: false,
      code: "disconnected",
      message: "Native host has exited.",
    });
  });

  it("fails when the host is not installed", async () => {
    const { helper, port } = setup();
    const result = helper.requestUpdate("1.1.0", () => undefined);
    port().drop(HOST_NOT_FOUND);
    await expect(result).resolves.toEqual({
      ok: false,
      code: "not_installed",
      message: "The update helper is not installed.",
    });
  });

  it("uses a new id per request", async () => {
    const { helper, port } = setup();
    const first = helper.status();
    port().reply(pong);
    await first;
    void helper.requestUpdate("1.1.0", () => undefined);
    expect(port().posted).toEqual([{ protocol: 1, id: "2", type: "update", version: "1.1.0" }]);
  });
});
