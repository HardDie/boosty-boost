import { beaconClientInfo, postClientInfo, putTimecode } from "./api";
import { StatQueue } from "./stat-queue";
import { type TimecodeRules, TimecodeTracker } from "./timecode";
import type { ParityClient, ParityDeps, ParityVideo, ParityViewer } from "./types";
import { VideoStatsTracker } from "./video-stats";

export interface ParityOptions {
  /** Boosty saves the resume position; on by default. */
  readonly saveTimecode?: boolean;
  /** Sends Boosty's `VIDEO_*` client stats; on by default. */
  readonly sendStats?: boolean;
  readonly timecodeRules?: TimecodeRules;
}

/**
 * Reproduces the Boosty requests the original player causes; see ADR 009.
 * One client per video element. Calls never throw.
 */
export function createParityClient(
  video: ParityVideo,
  viewer: ParityViewer,
  deps: ParityDeps,
  options: ParityOptions = {},
): ParityClient {
  const saveTimecode = options.saveTimecode ?? true;
  const sendStats = options.sendStats ?? true;

  const queue = new StatQueue({
    clock: deps.clock,
    send: (items) => postClientInfo(items, viewer, deps),
    beacon: (items) => beaconClientInfo(items, deps),
  });
  const stats = sendStats
    ? new VideoStatsTracker(video, viewer, (item) => {
        queue.add(item);
      })
    : undefined;
  const timecode = saveTimecode
    ? new TimecodeTracker({
        clock: deps.clock,
        duration: video.duration,
        save: (seconds) => putTimecode(video.videoId, seconds, viewer, deps),
        ...(options.timecodeRules === undefined ? {} : { rules: options.timecodeRules }),
      })
    : undefined;

  let disposed = false;
  const guard =
    (fn: () => void): (() => void) =>
    () => {
      if (!disposed) {
        fn();
      }
    };

  return {
    onResumeAt: (currentTime) => {
      if (disposed || !Number.isFinite(currentTime)) {
        return;
      }
      stats?.resumeAt(currentTime);
      timecode?.resumeAt(currentTime);
    },
    onPlay: guard(() => {
      stats?.play();
      timecode?.play();
    }),
    onProgress: (currentTime) => {
      if (disposed || !Number.isFinite(currentTime)) {
        return;
      }
      stats?.progress(currentTime);
      timecode?.progress(currentTime);
    },
    onPause: guard(() => {
      stats?.pause();
      timecode?.pause();
    }),
    onSeek: (from, to) => {
      if (disposed) {
        return;
      }
      stats?.seek(from, to);
      timecode?.seek(to);
    },
    onEnded: guard(() => {
      stats?.ended();
      timecode?.ended();
    }),
    flush: () => {
      queue.flush();
    },
    dispose: guard(() => {
      timecode?.dispose();
      queue.flush();
      disposed = true;
    }),
  };
}
