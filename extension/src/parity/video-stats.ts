import type { ClientInfoItem, ParityVideo, ParityViewer, VideoAction } from "./types";

/** Boosty's web build sends this literal as `app_version`. */
export const BOOSTY_APP_VERSION = "unknown";

/** Extra `data*` fields of one action. */
interface ActionData {
  readonly data2: string;
  readonly data3?: string;
}

/** Builds one wire item with the shared fields Boosty adds. */
export function clientInfoItem(
  action: VideoAction,
  data: ActionData,
  video: ParityVideo,
  viewer: ParityViewer,
): ClientInfoItem {
  const base = {
    app_id: "web" as const,
    app_version: BOOSTY_APP_VERSION,
    from_id: viewer.clientId,
    referer: "",
    referer_type: "",
    action,
    user_id: viewer.userId,
    email: null,
    blog_url: video.blog,
    url: `/${video.blog}/posts/${video.postId}`,
    data0: video.videoId,
    data1: video.vid ?? "",
    data2: data.data2,
    data4: video.postId,
  };
  return data.data3 === undefined ? base : { ...base, data3: data.data3 };
}

/** Progress bucket Boosty reports: nearest 10 %. */
export function progressBucket(currentTime: number, duration: number): number {
  if (!(duration > 0)) {
    return 0;
  }
  return Math.round((currentTime / duration) * 10) * 10;
}

/**
 * Mirrors the `VIDEO_*` events Boosty's post view logs.
 * 1. Every play: `VIDEO_RESUMED` with the last time.
 * 2. First play also: `VIDEO_STARTED` with the duration.
 * 3. Pause, end: `VIDEO_PAUSED`, `VIDEO_ENDED` with the last time.
 * 4. Seek: `VIDEO_REWOUND` with from and to.
 * 5. Each new 10 % bucket: `VIDEO_PROGRESS` with time and percent.
 */
export class VideoStatsTracker {
  private lastTime = 0;
  private started = false;
  private maxBucket = 0;

  constructor(
    private readonly video: ParityVideo,
    private readonly viewer: ParityViewer,
    private readonly emit: (item: ClientInfoItem) => void,
  ) {}

  /** Playback will start at `currentTime`; no ping. */
  resumeAt(currentTime: number): void {
    this.lastTime = currentTime;
  }

  play(): void {
    this.push("VIDEO_RESUMED", { data2: String(this.lastTime) });
    if (!this.started) {
      this.started = true;
      this.push("VIDEO_STARTED", { data2: String(this.video.duration) });
    }
  }

  progress(currentTime: number): void {
    this.lastTime = currentTime;
    const bucket = progressBucket(currentTime, this.video.duration);
    if (bucket > this.maxBucket) {
      this.maxBucket = bucket;
      this.push("VIDEO_PROGRESS", { data2: String(currentTime), data3: String(bucket) });
    }
  }

  pause(): void {
    this.push("VIDEO_PAUSED", { data2: String(this.lastTime) });
  }

  seek(from: number, to: number): void {
    this.push("VIDEO_REWOUND", { data2: String(from), data3: String(to) });
  }

  ended(): void {
    this.push("VIDEO_ENDED", { data2: String(this.lastTime) });
  }

  private push(action: VideoAction, data: ActionData): void {
    this.emit(clientInfoItem(action, data, this.video, this.viewer));
  }
}
