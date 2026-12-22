// Generates the tiny test stream of the e2e suite (roadmap step 17).
// Runs with plain Node; needs ffmpeg on PATH (`mise run ext:e2e:media` pins it).
//
//   node e2e/media/generate.ts
//
// Outputs are committed (about 1 MB), so CI needs no ffmpeg:
//   video-144.mp4, video-240.mp4  fragmented H.264, one global `sidx` each
//   audio.mp4                     fragmented AAC, one global `sidx`
//   progressive.mp4               muxed 144p + audio, `faststart`, for MP4 tests
// The fake CDN (`e2e/support/cdn.ts`) builds DASH and HLS manifests from them.
import { execFileSync } from "node:child_process";
import { join } from "node:path";

/** Length of the test video, seconds; longer than the 60 s buffer goal. */
const DURATION = 80;

const OUT = import.meta.dirname;
const GOP = "40"; // 4 s at 10 fps: one fragment per 4 s.

function ffmpeg(args: string[]): void {
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], {
    stdio: "inherit",
  });
}

// prettier-ignore
const fragmented = ["-movflags", "+frag_keyframe+dash+global_sidx", "-frag_duration", "4000000"];
// prettier-ignore
const x264 = [
  "-c:v", "libx264", "-profile:v", "main", "-preset", "veryslow", "-pix_fmt", "yuv420p",
  "-g", GOP, "-keyint_min", GOP, "-sc_threshold", "0", "-an",
];
const source = ["-f", "lavfi", "-i", `testsrc=size=426x240:rate=10:duration=${String(DURATION)}`];

// prettier-ignore
const videos = [
  { height: 144, width: 256, rate: "20k" },
  { height: 240, width: 426, rate: "40k" },
];
for (const { height, width, rate } of videos) {
  // prettier-ignore
  ffmpeg([
    ...source, ...x264, "-vf", `scale=${String(width)}:${String(height)}`,
    "-b:v", rate, "-maxrate", rate, "-bufsize", "80k", ...fragmented,
    join(OUT, `video-${String(height)}.mp4`),
  ]);
}
// prettier-ignore
ffmpeg([
  "-f", "lavfi", "-i", `sine=frequency=440:sample_rate=22050:duration=${String(DURATION)}`,
  "-c:a", "aac", "-b:a", "16k", "-ac", "1", ...fragmented, join(OUT, "audio.mp4"),
]);
// prettier-ignore
ffmpeg([
  "-i", join(OUT, "video-144.mp4"), "-i", join(OUT, "audio.mp4"),
  "-map", "0:v", "-map", "1:a", "-c", "copy", "-movflags", "+faststart",
  join(OUT, "progressive.mp4"),
]);
