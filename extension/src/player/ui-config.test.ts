import { describe, expect, it } from "vitest";

import { ACCENT } from "../shared/theme";
import { UI_CONFIG } from "./ui-config";

describe("UI_CONFIG", () => {
  it("has the required controls and no page-wide keys", () => {
    expect(UI_CONFIG.controlPanelElements).toEqual(
      expect.arrayContaining(["play_pause", "mute_volume", "picture_in_picture", "fullscreen"]),
    );
    expect(UI_CONFIG.overflowMenuButtons).toEqual(["quality", "playback_rate"]);
    expect(UI_CONFIG.enableKeyboardPlaybackControls).toBe(false);
    expect(UI_CONFIG.enableKeyboardPlaybackControlsInWindow).toBe(false);
    expect(UI_CONFIG.castSenderUrl).toBe("");
  });

  it("offers speeds from 0.25 to 4", () => {
    expect(UI_CONFIG.playbackRates[0]).toBe(0.25);
    expect(UI_CONFIG.playbackRates.at(-1)).toBe(4);
    expect(UI_CONFIG.playbackRateSliderMin).toBe(0.25);
    expect(UI_CONFIG.playbackRateSliderMax).toBe(4);
  });

  it("paints the played part of the bars with the accent", () => {
    expect(UI_CONFIG.seekBarColors.played).toBe(ACCENT);
    expect(UI_CONFIG.volumeBarColors.level).toBe(ACCENT);
    expect(UI_CONFIG.playbackRateBarColors.level).toBe(ACCENT);
  });
});
