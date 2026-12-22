import { refreshVideo } from "../boosty/api";
import type { BoostyResult, VideoSource } from "../boosty/types";
import { renderPlaceholder } from "../page/placeholder";
import type { PlayerRenderer, RenderOptions } from "../page/types";
import { bindPageLifecycle } from "../parity/lifecycle";
import type { ParityClient, ParityVideo } from "../parity/types";
import { type Clock, systemClock } from "../storage/clock";
import { createPositionSaver, decideSave, type PositionStore } from "../storage/positions";
import type { Settings } from "../storage/settings";
import { switchMessage } from "./backup/messages";
import { mountServerButton } from "./backup/server-button";
import { PLAYER_CSS } from "./css";
import type { DownloadRequester } from "./download/client";
import { mountDownloadMenu } from "./download/menu";
import { bindKeyboard, nextRate } from "./keyboard";
import { mountErrorUi } from "./overlay/error-ui";
import { createSession, type PlaybackSettings, type Session } from "./session";
import { mountStatsLine } from "./stats/stats-line";
import type { Engine, NetworkSignals, Unsubscribe } from "./types";

/** DOM parts the engine and its UI attach to. */
export interface EngineParts {
  /** Holds the video; the engine UI and fullscreen use it. */
  readonly container: HTMLElement;
  readonly video: HTMLVideoElement;
}

/** Builds the engine and its UI (Shaka in production, a fake in tests). */
export interface EngineFactory {
  /** Styles of the engine UI, put into the shadow root. */
  readonly css: string;
  /** `Engine.destroy()` must free the UI too. */
  create(parts: EngineParts): Engine;
}

/** Extension points for later steps (error overlay, stats, download). */
export interface PlayerSlots {
  /** Covers the video; for the error overlay (roadmap step 9). */
  readonly overlay: HTMLElement;
  /** Top right over the video; for a download button (roadmap step 12). */
  readonly actions: HTMLElement;
  /** Under the video; for the stats line (roadmap step 10). */
  readonly stats: HTMLElement;
}

/** A mounted player. */
export interface PlayerHandle {
  /** Focusable player box; keyboard shortcuts work inside it. */
  readonly root: HTMLElement;
  readonly media: HTMLVideoElement;
  readonly slots: PlayerSlots;
  /** Events (`state`, `error`, `errorCleared`, `stats`, `log`), retry, sources. */
  readonly session: Session;
  /** Fresh sources from the post API, for example right before a download. */
  refreshSource(): Promise<BoostyResult<VideoSource>>;
}

/** Dependencies of {@link createPlayerRenderer}. */
export interface PlayerDeps {
  readonly engine: EngineFactory;
  /** Latest settings, read at mount. */
  readonly settings: () => Settings;
  /** Persists a settings patch; never throws. */
  readonly saveSettings: (patch: Partial<PlaybackSettings & Pick<Settings, "showStats">>) => void;
  readonly positions: PositionStore;
  readonly network: NetworkSignals;
  /** Boosty pings for one video (ADR 009); undefined sends none. */
  readonly parity?: (video: ParityVideo) => ParityClient;
  readonly clock?: Clock;
  /** Saves files through the background (roadmap step 12); undefined hides the button. */
  readonly download?: DownloadRequester;
  /** Extension version for "Copy details"; defaults to `dev`. */
  readonly version?: string;
  /** Gets every mounted player; for later steps and tests. */
  readonly onPlayer?: (handle: PlayerHandle) => void;
  /** Gets diagnostics of every player; for later steps and tests. */
  readonly onError?: (error: unknown) => void;
}

function element<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  className: string,
): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  node.className = className;
  return node;
}

/**
 * Where to start: the original player's position (UC-08 1a), else the local
 * position, else Boosty's saved one, else 0 (UC-06).
 */
async function resumePosition(
  positions: PositionStore,
  video: VideoSource,
  startAt?: number,
): Promise<number> {
  if (startAt !== undefined && startAt > 0 && (video.duration <= 0 || startAt < video.duration)) {
    return startAt;
  }
  const local = await positions.getResumePosition(video.id);
  if (local > 0) {
    return local;
  }
  return decideSave(video.timeCode, video.duration) === "save" ? video.timeCode : 0;
}

function toggleFullscreen(container: HTMLElement): void {
  const doc = container.ownerDocument;
  // Truthiness: some engines leave `fullscreenElement` undefined.
  if (doc.fullscreenElement) {
    void doc.exitFullscreen().catch(() => undefined);
  } else {
    void container.requestFullscreen().catch(() => undefined);
  }
}

interface Built {
  readonly handle: PlayerHandle;
  readonly cleanup: Unsubscribe[];
}

function build(
  shadow: ShadowRoot,
  options: RenderOptions,
  deps: PlayerDeps,
  video: VideoSource,
  title: string,
  startPosition: number,
): Built {
  const doc = shadow.ownerDocument;
  const clock = deps.clock ?? systemClock;
  const style = doc.createElement("style");
  style.textContent = `${deps.engine.css}\n${PLAYER_CSS}`;

  const rootBox = element(doc, "div", "bb-root");
  const container = element(doc, "div", "bb-player");
  container.tabIndex = 0;
  const media = element(doc, "video", "bb-video");
  media.preload = "none";
  media.playsInline = true;
  if (video.preview !== undefined) {
    media.poster = video.preview;
  }
  const cover = element(doc, "div", "bb-cover");
  if (video.preview !== undefined) {
    cover.style.backgroundImage = `url("${video.preview.replaceAll('"', "%22")}")`;
  }
  const coverTitle = element(doc, "p", "bb-cover-title");
  coverTitle.textContent = title;
  const startButton = element(doc, "button", "bb-start");
  startButton.type = "button";
  startButton.textContent = "▶";
  startButton.setAttribute("aria-label", "Play");
  cover.append(startButton, coverTitle);
  const overlay = element(doc, "div", "bb-slot-overlay");
  overlay.dataset["slot"] = "overlay";
  const actions = element(doc, "div", "bb-slot-actions");
  actions.dataset["slot"] = "actions";
  container.append(media, cover, overlay, actions);

  const stats = element(doc, "div", "bb-slot-stats");
  stats.dataset["slot"] = "stats";
  const bar = element(doc, "div", "bb-bar");
  const original = element(doc, "button", "bb-original");
  original.type = "button";
  original.textContent = "Use Boosty player";
  original.addEventListener("click", () => {
    options.onUseOriginal(media.currentTime);
  });
  bar.append(original);
  rootBox.append(container, stats, bar);
  shadow.replaceChildren(style, rootBox);

  const engine = deps.engine.create({ container, video: media });
  const settings = deps.settings();
  const positionSaver = createPositionSaver({
    positions: deps.positions,
    videoId: video.id,
    clock,
    ...(deps.onError === undefined ? {} : { onError: deps.onError }),
  });
  const parity = deps.parity?.({
    videoId: video.id,
    postId: options.target.postId,
    blog: options.target.blog,
    duration: video.duration,
    ...(video.vid === undefined ? {} : { vid: video.vid }),
  });
  const refresh = (): Promise<BoostyResult<VideoSource>> =>
    refreshVideo(options.target.blog, options.target.postId, video.id, {
      fetch: options.fetch,
      ...(options.apiBase === undefined ? {} : { apiBase: options.apiBase }),
      ...(options.getAccessToken === undefined ? {} : { getAccessToken: options.getAccessToken }),
    });
  const session = createSession({
    engine,
    media,
    video,
    refresh,
    clock,
    network: deps.network,
    settings,
    saveSettings: deps.saveSettings,
    startPosition,
    positionSaver,
    ...(parity === undefined ? {} : { parity }),
  });

  const errorUi = mountErrorUi({
    slot: overlay,
    root: container,
    session,
    clock,
    version: deps.version ?? "dev",
    videoId: video.id,
    page: doc.location.href.split(/[?#]/)[0],
    userAgent: doc.defaultView?.navigator.userAgent,
  });
  const cleanup: Unsubscribe[] = [];
  cleanup.push(
    mountStatsLine({
      slot: stats,
      keyTarget: container,
      subscribe: (listener) => session.on("stats", listener),
      visible: settings.showStats,
      onVisibleChange: (showStats) => {
        deps.saveSettings({ showStats });
      },
    }),
    session.on("state", (state) => {
      cover.hidden = state.started;
    }),
    mountServerButton({
      bar,
      server: () => session.server(),
      setServer: (server) => {
        session.setServer(server);
      },
      subscribe: (listener) => session.on("server", listener),
    }),
    session.on("server", (change) => {
      errorUi.notify(switchMessage(change), "info");
    }),
    errorUi.dispose,
    bindKeyboard(container, {
      togglePlay: () => {
        session.togglePlay();
      },
      seekBy: (seconds) => {
        session.seekBy(seconds);
      },
      volumeBy: (delta) => {
        session.setVolume(media.volume + delta);
      },
      toggleFullscreen: () => {
        toggleFullscreen(container);
      },
      toggleMute: () => {
        media.muted = !media.muted;
      },
      rateStep: (direction) => {
        session.setRate(nextRate(engine.rate(), direction));
      },
    }),
  );
  const onStart = (): void => {
    session.start();
    container.focus({ preventScroll: true });
  };
  startButton.addEventListener("click", onStart);
  const onPointerDown = (): void => {
    container.focus({ preventScroll: true });
  };
  container.addEventListener("pointerdown", onPointerDown);
  cleanup.push(() => {
    startButton.removeEventListener("click", onStart);
    container.removeEventListener("pointerdown", onPointerDown);
  });

  if (deps.download !== undefined) {
    cleanup.push(
      mountDownloadMenu({
        slot: actions,
        source: () => session.source(),
        title,
        refresh,
        request: deps.download,
        notify: errorUi.notify,
      }),
    );
  }

  const view = doc.defaultView;
  if (view !== null) {
    cleanup.push(
      bindPageLifecycle(
        {
          flush: () => {
            parity?.flush();
            void positionSaver.flush();
          },
        },
        doc,
        view,
      ),
    );
  }

  return {
    handle: {
      root: container,
      media,
      slots: { overlay, actions, stats },
      session,
      refreshSource: refresh,
    },
    cleanup,
  };
}

/**
 * The real player renderer for the page controller (roadmap step 7).
 * Shows the loading view, then replaces it with the player.
 * The abort signal (unmount) disposes everything, the engine included.
 */
export function createPlayerRenderer(deps: PlayerDeps): PlayerRenderer {
  return async (shadow, options) => {
    // Read through a call: the signal can fire during every await.
    const aborted = (): boolean => options.signal.aborted;
    const loaded = await renderPlaceholder(shadow, options);
    if (loaded === undefined || aborted()) {
      return;
    }
    const start = await resumePosition(deps.positions, loaded.video, options.startAt);
    if (aborted()) {
      return;
    }
    const { handle, cleanup } = build(shadow, options, deps, loaded.video, loaded.title, start);
    const dispose = (): void => {
      for (const unsubscribe of cleanup.splice(0)) {
        unsubscribe();
      }
      // `dispose` never rejects.
      void handle.session.dispose();
    };
    options.signal.addEventListener("abort", dispose, { once: true });
    deps.onPlayer?.(handle);
  };
}
