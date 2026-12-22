import { MAX_PLAYBACK_RATE, MIN_PLAYBACK_RATE } from "../storage/settings";
import { PLAYBACK_RATES } from "./keyboard";

/**
 * Shaka UI options (ADR 010). Plain data; Shaka is not imported here.
 * 1. Bar: play, volume, time, menu (quality, speed), PiP, fullscreen.
 * 2. Shaka's own keys are off; `keyboard.ts` handles them inside our box.
 * 3. No cast, no document PiP (it loses our shadow styles), no context menu.
 */
export const UI_CONFIG = {
  controlPanelElements: [
    "play_pause",
    "mute_volume",
    "time_and_duration",
    "spacer",
    "overflow_menu",
    "picture_in_picture",
    "fullscreen",
  ],
  topControlPanelElements: [],
  overflowMenuButtons: ["quality", "playback_rate"],
  contextMenuElements: [],
  bigButtons: [],
  playbackRates: [...PLAYBACK_RATES],
  playbackRateSliderMin: MIN_PLAYBACK_RATE,
  playbackRateSliderMax: MAX_PLAYBACK_RATE,
  playbackRateSliderStep: 0.05,
  enableKeyboardPlaybackControls: false,
  enableKeyboardPlaybackControlsInWindow: false,
  customContextMenu: false,
  castReceiverAppId: "",
  castSenderUrl: "",
  documentPictureInPicture: { enabled: false },
  mediaSession: { enabled: false },
  enableTooltips: true,
  doubleClickForFullscreen: true,
  singleClickForPlayAndPause: true,
} as const;
