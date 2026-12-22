// Runs helper updates in the background worker, so closing the popup
// never closes the native port in the middle of a folder swap.
import * as v from "valibot";

import type { HelperClient, HelperProgress, HelperUpdateResult } from "./helper";

/** Name of the `runtime.connect` port between popup and background. */
export const UPDATE_PORT_NAME = "helper-update";

/** A `chrome.runtime.Port` between extension pages, behind an adapter. */
export interface RuntimePort {
  postMessage(message: object): void;
  onMessage(listener: (message: unknown) => void): void;
  onDisconnect(listener: () => void): void;
  disconnect(): void;
}

const UpdateRequestSchema = v.object({ type: v.literal("update"), version: v.string() });

const ProgressSchema = v.variant("stage", [
  v.object({ stage: v.literal("downloading"), received: v.number(), total: v.number() }),
  v.object({ stage: v.literal("verifying") }),
  v.object({ stage: v.literal("installing") }),
]);

const ResultSchema = v.variant("ok", [
  v.object({ ok: v.literal(true), version: v.string() }),
  v.object({ ok: v.literal(false), code: v.string(), message: v.string() }),
]);

const ReplySchema = v.variant("type", [
  v.object({ type: v.literal("progress"), progress: ProgressSchema }),
  v.object({ type: v.literal("result"), result: ResultSchema }),
]);

interface Job {
  readonly ports: Set<RuntimePort>;
  last: HelperProgress | undefined;
}

/**
 * Background side: serves update requests from popup ports.
 * One update runs at a time; a second request joins it.
 * After `done` it calls `reload` (`chrome.runtime.reload`).
 */
export function createUpdateRelay(
  helper: HelperClient,
  reload: () => void,
): (port: RuntimePort) => void {
  let job: Job | undefined;

  function send(ports: Iterable<RuntimePort>, message: object): void {
    for (const port of ports) {
      try {
        port.postMessage(message);
      } catch {
        // The popup closed; the update goes on without it.
      }
    }
  }

  async function run(version: string, current: Job): Promise<void> {
    const result = await helper
      .requestUpdate(version, (progress) => {
        current.last = progress;
        send(current.ports, { type: "progress", progress });
      })
      .catch((error: unknown): HelperUpdateResult => ({
        ok: false,
        code: "internal",
        message: error instanceof Error ? error.message : String(error),
      }));
    job = undefined;
    send(current.ports, { type: "result", result });
    if (result.ok) {
      reload();
    }
  }

  return (port) => {
    port.onDisconnect(() => {
      job?.ports.delete(port);
    });
    port.onMessage((raw) => {
      const parsed = v.safeParse(UpdateRequestSchema, raw);
      if (!parsed.success) {
        return;
      }
      if (job !== undefined) {
        job.ports.add(port);
        if (job.last !== undefined) {
          send([port], { type: "progress", progress: job.last });
        }
        return;
      }
      const current: Job = { ports: new Set([port]), last: undefined };
      job = current;
      void run(parsed.output.version, current);
    });
  };
}

/**
 * Popup side: a helper client whose `status` asks the helper directly
 * and whose `requestUpdate` runs in the background worker.
 */
export function createRelayedHelper(
  status: HelperClient["status"],
  connect: () => RuntimePort,
): HelperClient {
  return {
    status,
    requestUpdate: (version, onProgress) =>
      new Promise((resolve) => {
        let settled = false;
        const finish = (result: HelperUpdateResult): void => {
          if (!settled) {
            settled = true;
            resolve(result);
          }
        };
        try {
          const port = connect();
          port.onMessage((raw) => {
            const parsed = v.safeParse(ReplySchema, raw);
            if (!parsed.success) {
              return;
            }
            if (parsed.output.type === "progress") {
              onProgress(parsed.output.progress);
              return;
            }
            finish(parsed.output.result);
            port.disconnect();
          });
          port.onDisconnect(() => {
            finish({
              ok: false,
              code: "disconnected",
              message: "The background update stopped.",
            });
          });
          port.postMessage({ type: "update", version });
        } catch (error) {
          finish({
            ok: false,
            code: "connect",
            message: error instanceof Error ? error.message : String(error),
          });
        }
      }),
  };
}
