import { FakeClock } from "../storage/test-clock";
import type { BeaconFn, ParityDeps, ParityVideo, ParityViewer } from "./types";

/** Fake device id; never a real one. */
export const FAKE_CLIENT_ID = "00000000-0000-4000-8000-000000000001";

export const TEST_VIDEO: ParityVideo = {
  videoId: "46fdb24a-90f0-4f79-ba2d-3f2afe2cbc1a",
  vid: "17156004063885",
  postId: "26c93455-3a76-4c9a-b0a1-d4dbb3ab22e9",
  blog: "pixel_devil",
  duration: 2869,
};

export function testViewer(overrides: Partial<ParityViewer> = {}): ParityViewer {
  return {
    clientId: FAKE_CLIENT_ID,
    userId: null,
    locale: "en_US",
    accessToken: () => null,
    ...overrides,
  };
}

export interface RecordedCall {
  readonly url: string;
  readonly method: string;
  readonly headers: Record<string, string>;
  readonly body: string;
}

export interface TestDeps extends ParityDeps {
  readonly clock: FakeClock;
  readonly calls: RecordedCall[];
  readonly beacons: { url: string; body: string }[];
  readonly errors: { what: string; error: unknown }[];
}

/** Deps with a fake clock and a fetch that records calls and answers `status`. */
export function testDeps(status = 200, beaconResult = true): TestDeps {
  const calls: RecordedCall[] = [];
  const beacons: { url: string; body: string }[] = [];
  const errors: { what: string; error: unknown }[] = [];
  const beacon: BeaconFn = (url, body) => {
    beacons.push({ url, body: body.toString() });
    return beaconResult;
  };
  return {
    clock: new FakeClock(),
    calls,
    beacons,
    errors,
    beacon,
    onError: (what, error) => {
      errors.push({ what, error });
    },
    fetch: (input, init) => {
      calls.push({
        url: input,
        method: init?.method ?? "GET",
        headers: { ...(init?.headers as Record<string, string> | undefined) },
        body: init?.body instanceof URLSearchParams ? init.body.toString() : "",
      });
      return Promise.resolve(new Response("{}", { status }));
    },
  };
}

/** Decodes the `data=` form body of a stats call. */
export function decodeStats(body: string): unknown {
  const data = new URLSearchParams(body).get("data");
  return data === null ? null : JSON.parse(data);
}
