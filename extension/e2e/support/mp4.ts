import { readFileSync } from "node:fs";
import { join } from "node:path";

/** One media fragment (`moof` + `mdat`) of a fragmented MP4. */
export interface Fragment {
  readonly start: number;
  /** Inclusive last byte. */
  readonly end: number;
  readonly startTime: number;
  readonly duration: number;
}

/** A fragmented MP4 with one global `sidx`, as the CDN serves for DASH. */
export interface Track {
  readonly bytes: Buffer;
  /** `ftyp` + `moov`, inclusive byte range. */
  readonly init: readonly [number, number];
  /** The `sidx` box, inclusive byte range. */
  readonly index: readonly [number, number];
  readonly fragments: readonly Fragment[];
  readonly duration: number;
  /** RFC 6381 codec string. */
  readonly codecs: string;
}

interface Box {
  readonly type: string;
  readonly start: number;
  readonly size: number;
}

function topBoxes(bytes: Buffer): Box[] {
  const boxes: Box[] = [];
  for (let at = 0; at + 8 <= bytes.length;) {
    const size = bytes.readUInt32BE(at);
    boxes.push({ type: bytes.toString("latin1", at + 4, at + 8), start: at, size });
    if (size < 8) {
      break;
    }
    at += size;
  }
  return boxes;
}

function codecsOf(bytes: Buffer, moov: Box): string {
  const at = bytes.indexOf("avcC", moov.start, "latin1");
  if (at < 0 || at > moov.start + moov.size) {
    return "mp4a.40.2";
  }
  const hex = (offset: number): string =>
    bytes
      .readUInt8(at + offset)
      .toString(16)
      .padStart(2, "0");
  return `avc1.${hex(5)}${hex(6)}${hex(7)}`;
}

/** Parses a fragmented MP4 written by `e2e/media/generate.ts`. */
export function parseTrack(bytes: Buffer): Track {
  const boxes = topBoxes(bytes);
  const moov = boxes.find((box) => box.type === "moov");
  const sidx = boxes.find((box) => box.type === "sidx");
  if (moov === undefined || sidx === undefined) {
    throw new Error("not a fragmented MP4 with a global sidx");
  }
  let at = sidx.start + 8;
  const version = bytes.readUInt8(at);
  at += 4 + 4; // version, flags, reference_ID
  const timescale = bytes.readUInt32BE(at);
  at += 4;
  let time: number;
  let offset: number;
  if (version === 0) {
    time = bytes.readUInt32BE(at);
    offset = bytes.readUInt32BE(at + 4);
    at += 8;
  } else {
    time = Number(bytes.readBigUInt64BE(at));
    offset = Number(bytes.readBigUInt64BE(at + 8));
    at += 16;
  }
  const count = bytes.readUInt16BE(at + 2);
  at += 4;
  const fragments: Fragment[] = [];
  let start = sidx.start + sidx.size + offset;
  for (let i = 0; i < count; i++) {
    const size = bytes.readUInt32BE(at) & 0x7fffffff;
    const ticks = bytes.readUInt32BE(at + 4);
    fragments.push({
      start,
      end: start + size - 1,
      startTime: time / timescale,
      duration: ticks / timescale,
    });
    start += size;
    time += ticks;
    at += 12;
  }
  return {
    bytes,
    init: [0, moov.start + moov.size - 1],
    index: [sidx.start, sidx.start + sidx.size - 1],
    fragments,
    duration: time / timescale,
    codecs: codecsOf(bytes, moov),
  };
}

const MEDIA_DIR = join(import.meta.dirname, "..", "media");

/** Reads a committed test media file. */
export function readMedia(name: string): Buffer {
  return readFileSync(join(MEDIA_DIR, name));
}
