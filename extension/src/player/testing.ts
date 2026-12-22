// Test fakes of the player core: engine, media element, network.
import type { VideoSource } from "../boosty/types";
import type { HostRule } from "./request-filter";
import type {
  BufferedRange,
  Engine,
  EngineEvent,
  EngineStats,
  MediaLike,
  NetworkSignals,
  QualityTrack,
  SegmentRange,
  Unsubscribe,
} from "./types";

/** One `load()` call of {@link FakeEngine}; settle it by hand. */
export interface FakeLoad {
  readonly url: string;
  readonly startTime: number;
  readonly mimeType: string;
  resolve(): void;
  reject(error: unknown): void;
}

/** An engine whose loads resolve only when the test says so. */
export class FakeEngine implements Engine {
  readonly loads: FakeLoad[] = [];
  tracks: QualityTrack[] = [
    { height: 360, width: 640, bandwidth: 800_000, active: true },
    { height: 720, width: 1280, bandwidth: 2_500_000, active: false },
    { height: 1080, width: 1920, bandwidth: 5_000_000, active: false },
  ];
  auto = true;
  currentRate = 1;
  destroyed = false;
  destroyError: unknown = undefined;
  ranges: BufferedRange[] = [];
  /** What {@link FakeEngine.appendingSegment} returns. */
  appending: SegmentRange | undefined = undefined;
  readonly dropped: SegmentRange[] = [];
  readonly selected: number[] = [];
  readonly rates: number[] = [];
  /** Every {@link FakeEngine.setHostRule} call. */
  readonly hostRules: (HostRule | null)[] = [];
  private readonly listeners = new Set<(event: EngineEvent) => void>();

  load(url: string, startTime: number, mimeType: string): Promise<void> {
    return new Promise((resolve, reject) => {
      this.loads.push({ url, startTime, mimeType, resolve, reject });
    });
  }

  get lastLoad(): FakeLoad | undefined {
    return this.loads.at(-1);
  }

  destroy(): Promise<void> {
    this.destroyed = true;
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- engines reject with plain error objects
    return this.destroyError === undefined ? Promise.resolve() : Promise.reject(this.destroyError);
  }

  qualities(): QualityTrack[] {
    return this.tracks;
  }

  isAutoQuality(): boolean {
    return this.auto;
  }

  setAutoQuality(): void {
    this.auto = true;
  }

  selectQuality(height: number): boolean {
    if (!this.tracks.some((track) => track.height === height)) {
      return false;
    }
    this.auto = false;
    this.selected.push(height);
    this.tracks = this.tracks.map((track) => ({ ...track, active: track.height === height }));
    return true;
  }

  rate(): number {
    return this.currentRate;
  }

  setRate(rate: number): void {
    this.currentRate = rate;
    this.rates.push(rate);
  }

  stats(): EngineStats {
    return { estimatedBandwidth: 4e6, streamBandwidth: 1e6, width: 640, height: 360 };
  }

  buffered(): BufferedRange[] {
    return this.ranges;
  }

  appendingSegment(): SegmentRange | undefined {
    return this.appending;
  }

  dropSegment(range: SegmentRange): void {
    this.dropped.push(range);
  }

  setHostRule(rule: HostRule | null): void {
    this.hostRules.push(rule);
  }

  get hostRule(): HostRule | null {
    return this.hostRules.at(-1) ?? null;
  }

  subscribe(listener: (event: EngineEvent) => void): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  get listenerCount(): number {
    return this.listeners.size;
  }

  emit(event: EngineEvent): void {
    for (const listener of [...this.listeners]) {
      listener(event);
    }
  }
}

/** A media element with no decoder; events fire only through {@link FakeMedia.fire}. */
export class FakeMedia extends EventTarget implements MediaLike {
  private time = 0;
  duration = Number.NaN;
  paused = true;
  ended = false;
  volume = 1;
  muted = false;
  playError: unknown = undefined;
  readonly calls: string[] = [];

  get currentTime(): number {
    return this.time;
  }

  set currentTime(value: number) {
    this.time = value;
    this.calls.push(`seek:${String(value)}`);
    this.fire("seeking");
  }

  /** Moves the playhead without a seek and fires `timeupdate`. */
  advance(to: number): void {
    this.time = to;
    this.fire("timeupdate");
  }

  play(): Promise<void> {
    this.calls.push("play");
    if (this.playError !== undefined) {
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- tests pick the reason
      return Promise.reject(this.playError);
    }
    if (this.paused) {
      this.paused = false;
      this.fire("play");
    }
    return Promise.resolve();
  }

  pause(): void {
    this.calls.push("pause");
    if (!this.paused) {
      this.paused = true;
      this.fire("pause");
    }
  }

  fire(type: string): void {
    this.dispatchEvent(new Event(type));
  }
}

/** Online state the test flips by hand. */
export class FakeNetwork implements NetworkSignals {
  online = true;
  private readonly listeners = new Set<(online: boolean) => void>();

  isOnline(): boolean {
    return this.online;
  }

  subscribe(listener: (online: boolean) => void): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  set(online: boolean): void {
    this.online = online;
    for (const listener of [...this.listeners]) {
      listener(online);
    }
  }
}

/** A video with every stream kind; URLs are fake. */
export function testVideo(overrides: Partial<VideoSource> = {}): VideoSource {
  return {
    id: "46fdb24a-90f0-4f79-ba2d-3f2afe2cbc1a",
    vid: "17156004063885",
    title: "Test video",
    duration: 600,
    timeCode: 0,
    dash: "https://vd1.okcdn.ru/?ct=6&sig=a",
    hls: "https://vd1.okcdn.ru/video.m3u8?sig=a",
    mp4: [
      { quality: "low", height: 360, url: "https://vd1.okcdn.ru/?type=1" },
      { quality: "high", height: 720, url: "https://vd1.okcdn.ru/?type=3" },
    ],
    ...overrides,
  };
}

/** Lets promise callbacks run. */
export async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await Promise.resolve();
  }
}
