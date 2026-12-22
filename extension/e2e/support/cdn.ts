import { type Fragment, parseTrack, readMedia, type Track } from "./mp4";

/** Kinds of CDN response the fake serves (by the `ct` query param, ADR 009). */
export type MediaKind = "dash" | "hls" | "hls-media" | "video" | "audio" | "mp4";

/** One recorded CDN request. */
export interface CdnRequest {
  readonly url: URL;
  readonly kind: MediaKind | "unknown";
  readonly method: string;
  /** The `bytes=A-B` query value, if any. */
  readonly bytes: string | null;
  /** The `Range` header, if any; the player must never send one (ADR 009). */
  readonly range: string | null;
  readonly cookie: boolean;
  /** True when an `Authorization` header came; the CDN must never get one (ADR 009). */
  readonly authorization: boolean;
  readonly time: number;
}

/** What a fault hook returns: abort, an HTTP status, or corrupt bytes. */
export type Fault = "abort" | "corrupt" | number;

export type FaultHook = (request: CdnRequest) => Fault | undefined;

/** Response the route handler sends. */
export type CdnResponse =
  | { readonly abort: true }
  | {
      readonly abort?: false;
      readonly status: number;
      readonly contentType: string;
      readonly body: Buffer | string;
      readonly headers?: Record<string, string>;
    };

/** Video qualities of the test stream; `type` is the CDN quality index. */
const VIDEO = [
  { type: "0", file: "video-144.mp4", width: 256, height: 144, bandwidth: 20_000 },
  { type: "1", file: "video-240.mp4", width: 426, height: 240, bandwidth: 40_000 },
] as const;
const AUDIO = { type: "0", file: "audio.mp4", bandwidth: 16_000 } as const;

interface Media {
  readonly videos: ReadonlyMap<string, Track>;
  readonly audio: Track;
  readonly progressive: Buffer;
}

let media: Media | undefined;

/** Parsed test media; read once per worker. */
export function testMedia(): Media {
  media ??= {
    videos: new Map(VIDEO.map((v) => [v.type, parseTrack(readMedia(v.file))])),
    audio: parseTrack(readMedia(AUDIO.file)),
    progressive: readMedia("progressive.mp4"),
  };
  return media;
}

/** Duration of the test video, whole seconds. */
export function testDuration(): number {
  return Math.round(testMedia().audio.duration);
}

/** Response kind of a CDN URL, by its `ct` param. */
export function kindOf(url: URL): MediaKind | "unknown" {
  switch (url.searchParams.get("ct")) {
    case "6":
      return "dash";
    case "8":
      return "hls";
    case "9":
      return "hls-media";
    case "11":
      return "video";
    case "12":
      return "audio";
    case "0":
      return "mp4";
    case null:
    default:
      return "unknown";
  }
}

/** Query of `url` without `ct`, `type` and `bytes`, kept byte for byte. */
function signedParams(url: URL): string[] {
  return url.search
    .slice(1)
    .split("&")
    .filter((p) => p !== "" && !/^(ct|type|bytes)=/.test(p));
}

function xmlQuery(params: string[]): string {
  return `?${params.join("&amp;")}`;
}

function iso(seconds: number): string {
  return `PT${seconds.toFixed(3)}S`;
}

/** An on-demand DASH manifest like the CDN's: SegmentBase, relative query BaseURL. */
export function dashManifest(url: URL): string {
  const { videos, audio } = testMedia();
  const base = signedParams(url);
  const representation = (
    id: string,
    track: Track,
    params: string[],
    attrs: string,
  ): string => `      <Representation id="${id}" codecs="${track.codecs}" ${attrs}>
        <BaseURL>${xmlQuery(params)}</BaseURL>
        <SegmentBase indexRange="${String(track.index[0])}-${String(track.index[1])}">
          <Initialization range="${String(track.init[0])}-${String(track.init[1])}"/>
        </SegmentBase>
      </Representation>`;
  const video = VIDEO.map((v) => {
    const track = videos.get(v.type);
    if (track === undefined) {
      throw new Error(`no track ${v.type}`);
    }
    return representation(
      `v${v.type}`,
      track,
      [...base, `type=${v.type}`, "ct=11"],
      `bandwidth="${String(v.bandwidth)}" width="${String(v.width)}" height="${String(v.height)}" frameRate="10"`,
    );
  }).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<MPD xmlns="urn:mpeg:dash:schema:mpd:2011" profiles="urn:mpeg:dash:profile:isoff-on-demand:2011" type="static" mediaPresentationDuration="${iso(audio.duration)}" minBufferTime="PT12S">
  <Period start="PT0S">
    <AdaptationSet contentType="video" mimeType="video/mp4" segmentAlignment="true" startWithSAP="1">
${video}
    </AdaptationSet>
    <AdaptationSet contentType="audio" mimeType="audio/mp4" lang="und" segmentAlignment="true" startWithSAP="1">
${representation("a0", audio, [...base, `type=${AUDIO.type}`, "ct=12"], `bandwidth="${String(AUDIO.bandwidth)}" audioSamplingRate="22050"`)}
    </AdaptationSet>
  </Period>
</MPD>
`;
}

/** HLS master playlist over the same fMP4 files (byte-range segments). */
export function hlsMaster(url: URL): string {
  const { videos, audio } = testMedia();
  const base = signedParams(url);
  const media = (ct: string, type: string, kind: string): string =>
    `?${[...base, `type=${type}`, `ct=9`, `of=${ct}`, `kind=${kind}`].join("&")}`;
  const lines = [
    "#EXTM3U",
    "#EXT-X-VERSION:7",
    "#EXT-X-INDEPENDENT-SEGMENTS",
    `#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="audio",DEFAULT=YES,AUTOSELECT=YES,URI="${media("12", AUDIO.type, "audio")}"`,
  ];
  for (const v of VIDEO) {
    const track = videos.get(v.type);
    lines.push(
      `#EXT-X-STREAM-INF:BANDWIDTH=${String(v.bandwidth + AUDIO.bandwidth)},RESOLUTION=${String(v.width)}x${String(v.height)},CODECS="${track?.codecs ?? ""},${audio.codecs}",AUDIO="aud"`,
      media("11", v.type, "video"),
    );
  }
  return `${lines.join("\n")}\n`;
}

/** HLS media playlist of one track; segments point at `ct=11|12` byte ranges. */
export function hlsMedia(url: URL): string {
  const { videos, audio } = testMedia();
  const ct = url.searchParams.get("of") ?? "11";
  const type = url.searchParams.get("type") ?? "0";
  const track = ct === "12" ? audio : videos.get(type);
  if (track === undefined) {
    throw new Error(`no track ${type}`);
  }
  const base = signedParams(url).filter((p) => !/^(of|kind)=/.test(p));
  const uri = `?${[...base, `type=${type}`, `ct=${ct}`].join("&")}`;
  const range = (from: number, to: number): string => `${String(to - from + 1)}@${String(from)}`;
  const lines = [
    "#EXTM3U",
    "#EXT-X-VERSION:7",
    "#EXT-X-PLAYLIST-TYPE:VOD",
    `#EXT-X-TARGETDURATION:${String(Math.ceil(Math.max(...track.fragments.map((f) => f.duration))))}`,
    "#EXT-X-MEDIA-SEQUENCE:0",
    `#EXT-X-MAP:URI="${uri}",BYTERANGE="${range(track.init[0], track.init[1])}"`,
  ];
  for (const fragment of track.fragments) {
    lines.push(
      `#EXTINF:${fragment.duration.toFixed(3)},`,
      `#EXT-X-BYTERANGE:${range(fragment.start, fragment.end)}`,
      uri,
    );
  }
  lines.push("#EXT-X-ENDLIST");
  return `${lines.join("\n")}\n`;
}

function parseRange(value: string | null, size: number): [number, number] | undefined {
  const match = value === null ? null : /^(?:bytes=)?(\d+)-(\d*)$/.exec(value);
  if (match === null) {
    return undefined;
  }
  const from = Number(match[1]);
  const to = match[2] === "" ? size - 1 : Math.min(Number(match[2]), size - 1);
  return [from, to];
}

/** Fragments of `track` that overlap the byte range. */
export function fragmentsIn(track: Track, from: number, to: number): Fragment[] {
  return track.fragments.filter((f) => f.start <= to && f.end >= from);
}

/** The media track a `ct=11|12` request reads. */
export function trackOf(request: CdnRequest): Track | undefined {
  const { videos, audio } = testMedia();
  if (request.kind === "audio") {
    return audio;
  }
  return request.kind === "video"
    ? videos.get(request.url.searchParams.get("type") ?? "")
    : undefined;
}

function corrupt(bytes: Buffer): Buffer {
  // A bad box size and garbage: the browser's MP4 parser rejects it.
  const out = Buffer.alloc(bytes.length, 0xa5);
  out.writeUInt32BE(9, 0);
  return out;
}

/** Answers one CDN request from the test media. */
export function serveCdn(request: CdnRequest, fault: Fault | undefined): CdnResponse {
  if (fault === "abort") {
    return { abort: true };
  }
  if (typeof fault === "number") {
    return { status: fault, contentType: "text/plain", body: "fault" };
  }
  const { url } = request;
  const manifest =
    request.kind === "dash" || request.kind === "hls" || request.kind === "hls-media";
  if (fault === "corrupt" && manifest) {
    // Parses as neither DASH nor HLS: a manifest error, not a network one.
    return { status: 200, contentType: "text/plain", body: "not a manifest" };
  }
  switch (request.kind) {
    case "dash":
      return { status: 200, contentType: "application/dash+xml", body: dashManifest(url) };
    case "hls":
      return { status: 200, contentType: "application/x-mpegurl", body: hlsMaster(url) };
    case "hls-media":
      return { status: 200, contentType: "application/x-mpegurl", body: hlsMedia(url) };
    case "video":
    case "audio": {
      const track = trackOf(request);
      if (track === undefined) {
        return { status: 404, contentType: "text/plain", body: "no track" };
      }
      // No range at all: the whole file, as the real CDN answers.
      const range = parseRange(request.bytes ?? request.range ?? "0-", track.bytes.length);
      if (range === undefined) {
        return { status: 416, contentType: "text/plain", body: "bad range" };
      }
      let body = track.bytes.subarray(range[0], range[1] + 1);
      if (fault === "corrupt") {
        body = corrupt(body);
      }
      const contentType = request.kind === "audio" ? "audio/mp4" : "video/mp4";
      // The real CDN answers `bytes=` with 200 and a Range header with 206.
      return request.bytes === null
        ? {
            status: 206,
            contentType,
            body,
            headers: {
              "content-range": `bytes ${String(range[0])}-${String(range[1])}/${String(track.bytes.length)}`,
            },
          }
        : { status: 200, contentType, body };
    }
    case "mp4": {
      const file = testMedia().progressive;
      const range = parseRange(request.range, file.length);
      if (range === undefined) {
        return {
          status: 200,
          contentType: "video/mp4",
          body: file,
          headers: { "accept-ranges": "bytes" },
        };
      }
      return {
        status: 206,
        contentType: "video/mp4",
        body: file.subarray(range[0], range[1] + 1),
        headers: {
          "accept-ranges": "bytes",
          "content-range": `bytes ${String(range[0])}-${String(range[1])}/${String(file.length)}`,
        },
      };
    }
    case "unknown":
      return { status: 404, contentType: "text/plain", body: "unknown ct" };
  }
}
