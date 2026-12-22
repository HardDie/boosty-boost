export { KEPT_ATTRIBUTE, startPage } from "./controller";
export type { PageHandle, PageOptions } from "./controller";
export { createPlayerDetector } from "./detector";
export type { DetectorOptions, PlayerDetector } from "./detector";
export { seekOriginal, takeOriginalPosition, validPosition } from "./handoff";
export { HIDDEN_ATTRIBUTE, mountReplacement } from "./mount";
export type { Mount, MountOptions } from "./mount";
export { describeBoostyError, LOADING_TEXT, renderPlaceholder } from "./placeholder";
export type { LoadedVideo, PlaceholderOptions } from "./placeholder";
export { mountReturnButton, RETURN_ATTRIBUTE, RETURN_TEXT } from "./return-button";
export {
  blogFromPageUrl,
  findPlayerRoots,
  HOST_ATTRIBUTE,
  PLAYER_ROOT_SELECTOR,
  POST_LINK_SELECTOR,
  POST_ROOT_SELECTOR,
  resolvePlayer,
  sameTarget,
  VIDEO_BLOCK_SELECTOR,
  videoIdOf,
} from "./selectors";
export { collectVideos, suppressVideos } from "./suppress";
export type { Release } from "./suppress";
export type {
  FoundPlayer,
  KeepReason,
  PlayerRenderer,
  PlayerTarget,
  RenderOptions,
  Unsubscribe,
} from "./types";
export { watchUrl } from "./url-watcher";
export type { UrlWatcher, UrlWatchTarget } from "./url-watcher";
