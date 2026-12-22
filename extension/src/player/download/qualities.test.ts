import { describe, expect, it } from "vitest";

import type { VideoSource } from "../../boosty/types";
import { downloadChoices, qualityLabel } from "./qualities";

const VIDEO: VideoSource = {
  id: "v1",
  title: "",
  duration: 10,
  timeCode: 0,
  mp4: [
    { quality: "tiny", height: 144, url: "https://vd1.okcdn.ru/144" },
    { quality: "high", height: 720, url: "https://vd1.okcdn.ru/720" },
    { quality: "low", height: 360, url: "https://vd1.okcdn.ru/360" },
  ],
};

describe("qualityLabel", () => {
  it("names a file by its height", () => {
    expect(qualityLabel({ quality: "full_hd", height: 1080, url: "" })).toBe("1080p");
  });
});

describe("downloadChoices", () => {
  it("lists the MP4 files highest first", () => {
    expect(downloadChoices(VIDEO).map((choice) => choice.label)).toEqual(["720p", "360p", "144p"]);
    expect(VIDEO.mp4[0]?.quality).toBe("tiny");
  });

  it("is empty without MP4 files", () => {
    expect(downloadChoices({ ...VIDEO, mp4: [] })).toEqual([]);
  });
});
