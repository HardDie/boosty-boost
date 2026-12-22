import type { ShakaRequestConfig } from "../parity/policy";
import { isEngineError } from "./errors";
import { distinctHeights } from "./quality";
import { type HostRule, rangeToQuery, type RangeRequest, rewriteHost } from "./request-filter";
import type { Engine, EngineEvent, QualityTrack, SegmentRange } from "./types";

/** A Shaka player event. */
export interface ShakaEventLike {
  readonly type: string;
  readonly detail?: unknown;
  readonly buffering?: unknown;
  /** `segmentappended`: segment start, seconds. */
  readonly start?: unknown;
  /** `segmentappended`: `video`, `audio` or `text`. */
  readonly contentType?: unknown;
}

/** The part of a Shaka `Response` the response filter changes. */
export interface ShakaResponseLike {
  data: ArrayBuffer | ArrayBufferView;
}

/** The part of a Shaka `RequestContext` we read; `segment` is a `SegmentReference`. */
export interface ShakaRequestContextLike {
  readonly stream?: { readonly type: string } | null | undefined;
  readonly segment?:
    { readonly getStartTime: () => number; readonly getEndTime: () => number } | null | undefined;
}

type ResponseFilter = (
  type: number,
  response: ShakaResponseLike,
  context?: ShakaRequestContextLike,
) => void;

/** A Shaka `VideoTrack`. */
export interface ShakaVideoTrackLike {
  readonly active: boolean;
  readonly bandwidth: number;
  readonly height: number | null;
  readonly width: number | null;
  /** Frames per second from the manifest; null or absent when unknown. */
  readonly frameRate?: number | null;
}

type ShakaListener = (event: ShakaEventLike) => void;

/** The part of `shaka.Player` the engine uses; tests pass a fake. */
export interface ShakaPlayerLike {
  load(uri: string, startTime?: number | null, mimeType?: string | null): Promise<unknown>;
  destroy(): Promise<unknown>;
  configure(config: object): boolean;
  getConfiguration(): { readonly abr: { readonly enabled: boolean } };
  getVideoTracks(): ShakaVideoTrackLike[];
  selectVideoTrack(track: ShakaVideoTrackLike, clearBuffer?: boolean): void;
  getPlaybackRate(): number;
  trickPlay(rate: number, useTrickPlayTrack?: boolean): void;
  getStats(): {
    readonly estimatedBandwidth: number;
    readonly streamBandwidth: number;
    readonly width: number;
    readonly height: number;
  };
  getBufferedInfo(): { readonly total: readonly { start: number; end: number }[] };
  addEventListener(type: string, listener: ShakaListener): void;
  removeEventListener(type: string, listener: ShakaListener): void;
  getNetworkingEngine(): {
    registerRequestFilter(filter: (type: number, request: RangeRequest) => void): void;
    registerResponseFilter(filter: ResponseFilter): void;
  } | null;
}

/** Shaka event name to our event. */
const EVENT_MAP: Readonly<Record<string, (event: ShakaEventLike) => EngineEvent | null>> = {
  error: (event) => (isEngineError(event.detail) ? { type: "error", error: event.detail } : null),
  buffering: (event) => ({ type: "buffering", buffering: event.buffering === true }),
  stalldetected: () => ({ type: "stall" }),
  gapjumped: () => ({ type: "gapJumped" }),
  variantchanged: () => ({ type: "quality" }),
  abrstatuschanged: () => ({ type: "quality" }),
  ratechange: () => ({ type: "rate" }),
};

/** The best track of `height`: the active one, else the highest bitrate. */
function trackOf(
  tracks: readonly ShakaVideoTrackLike[],
  height: number,
): ShakaVideoTrackLike | undefined {
  const same = tracks.filter((track) => track.height === height);
  return (
    same.find((track) => track.active) ??
    same.reduce<ShakaVideoTrackLike | undefined>(
      (best, track) => (best === undefined || track.bandwidth > best.bandwidth ? track : best),
      undefined,
    )
  );
}

/** Whole frames per second (29.97 → 30, 59.94 → 60); undefined when unknown. */
export function roundFrameRate(frameRate: number | null | undefined): number | undefined {
  if (typeof frameRate !== "number" || !Number.isFinite(frameRate) || frameRate <= 0) {
    return undefined;
  }
  return Math.round(frameRate);
}

/** Segment starts closer than this, seconds, are the same segment. */
const SAME_START_SEC = 0.05;

function sameRange(a: SegmentRange, contentType: unknown, start: unknown): boolean {
  return (
    a.contentType === contentType &&
    typeof start === "number" &&
    Math.abs(a.start - start) <= SAME_START_SEC
  );
}

/** The media segment of a response, from its request context; none for init segments. */
function rangeOf(context: ShakaRequestContextLike | undefined): SegmentRange | undefined {
  const contentType = context?.stream?.type;
  const segment = context?.segment ?? undefined;
  if (contentType === undefined || segment === undefined) {
    return undefined;
  }
  return { contentType, start: segment.getStartTime(), end: segment.getEndTime() };
}

/**
 * Wraps a Shaka player as an {@link Engine} (ADR 010).
 * Applies the request config and the `bytes=` query filter (ADR 009).
 * Sends requests to the backup server when the session says so (roadmap step 23).
 * Tracks which segment is being appended, to blame append errors on it (ADR 010, item 19).
 */
export function createShakaEngine(player: ShakaPlayerLike, config: ShakaRequestConfig): Engine {
  /** Fetched but not appended yet, per content type; Shaka appends one at a time. */
  const appending = new Map<string, SegmentRange>();
  const dropped: SegmentRange[] = [];
  let hostRule: HostRule | null = null;
  player.configure(config);
  const networking = player.getNetworkingEngine();
  networking?.registerRequestFilter((_type, request) => {
    rewriteHost(request, hostRule);
    rangeToQuery(request);
  });
  networking?.registerResponseFilter((_type, response, context) => {
    const range = rangeOf(context);
    if (range === undefined) {
      return;
    }
    if (dropped.some((bad) => sameRange(bad, range.contentType, range.start))) {
      // Shaka appends nothing for empty data; playback skips the hole later.
      response.data = new ArrayBuffer(0);
      return;
    }
    // Re-inserted, so the map keeps the oldest fetch first.
    appending.delete(range.contentType);
    appending.set(range.contentType, range);
  });
  player.addEventListener("segmentappended", (event) => {
    const type = event.contentType;
    const range = typeof type === "string" ? appending.get(type) : undefined;
    if (range !== undefined && sameRange(range, type, event.start)) {
      appending.delete(range.contentType);
    }
  });

  return {
    load: async (url, startTime, mimeType) => {
      appending.clear();
      await player.load(url, startTime, mimeType);
    },
    destroy: async () => {
      await player.destroy();
    },
    qualities: () => {
      const tracks = player.getVideoTracks();
      return distinctHeights(tracks.map((track) => track.height)).map((height): QualityTrack => {
        const track = trackOf(tracks, height);
        return {
          height,
          width: track?.width ?? null,
          bandwidth: track?.bandwidth ?? 0,
          active: tracks.some((item) => item.height === height && item.active),
        };
      });
    },
    isAutoQuality: () => player.getConfiguration().abr.enabled,
    setAutoQuality: () => {
      player.configure({ abr: { enabled: true } });
    },
    selectQuality: (height) => {
      const track = trackOf(player.getVideoTracks(), height);
      if (track === undefined) {
        return false;
      }
      player.configure({ abr: { enabled: false } });
      player.selectVideoTrack(track, true);
      return true;
    },
    rate: () => player.getPlaybackRate(),
    setRate: (rate) => {
      player.trickPlay(rate, false);
    },
    stats: () => {
      const stats = player.getStats();
      const frameRate = roundFrameRate(
        player.getVideoTracks().find((track) => track.active)?.frameRate,
      );
      return {
        estimatedBandwidth: stats.estimatedBandwidth,
        streamBandwidth: stats.streamBandwidth,
        width: stats.width,
        height: stats.height,
        ...(frameRate === undefined ? {} : { frameRate }),
      };
    },
    buffered: () => player.getBufferedInfo().total.map(({ start, end }) => ({ start, end })),
    appendingSegment: () => appending.values().next().value,
    dropSegment: (range) => {
      if (!dropped.some((bad) => sameRange(bad, range.contentType, range.start))) {
        dropped.push(range);
      }
    },
    setHostRule: (rule) => {
      hostRule = rule;
    },
    subscribe: (listener) => {
      const bound = Object.entries(EVENT_MAP).map(([type, map]): [string, ShakaListener] => [
        type,
        (event) => {
          const mapped = map(event);
          if (mapped !== null) {
            listener(mapped);
          }
        },
      ]);
      for (const [type, handler] of bound) {
        player.addEventListener(type, handler);
      }
      return () => {
        for (const [type, handler] of bound.splice(0)) {
          player.removeEventListener(type, handler);
        }
      };
    },
  };
}
