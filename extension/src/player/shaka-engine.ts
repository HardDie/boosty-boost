import type { ShakaRequestConfig } from "../parity/policy";
import { isEngineError } from "./errors";
import { distinctHeights } from "./quality";
import { rangeToQuery, type RangeRequest } from "./request-filter";
import type { Engine, EngineEvent, QualityTrack } from "./types";

/** A Shaka player event. */
export interface ShakaEventLike {
  readonly type: string;
  readonly detail?: unknown;
  readonly buffering?: unknown;
}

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

/**
 * Wraps a Shaka player as an {@link Engine} (ADR 010).
 * Applies the request config and the `bytes=` query filter (ADR 009).
 */
export function createShakaEngine(player: ShakaPlayerLike, config: ShakaRequestConfig): Engine {
  player.configure(config);
  player.getNetworkingEngine()?.registerRequestFilter((_type, request) => {
    rangeToQuery(request);
  });

  return {
    load: async (url, startTime, mimeType) => {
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
