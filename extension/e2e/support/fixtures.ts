import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  type BrowserContext,
  chromium,
  expect,
  type Locator,
  type Page,
  test as base,
  type Worker,
} from "@playwright/test";

import { FakeBoosty, POST_URL } from "./boosty";

/** The built extension (`mise run ext:build`). */
export const EXTENSION_DIR = join(import.meta.dirname, "..", "..", ".output", "chrome-mv3");
/** Pinned by the manifest `key` (CLAUDE.md, 4.1.9). */
export const EXTENSION_ID = "fndjhinjijfmabehhdgnpdclnhblphhm";

/** Snapshot of our `<video>`. */
export interface VideoState {
  readonly time: number;
  readonly paused: boolean;
  readonly readyState: number;
  readonly rate: number;
  readonly volume: number;
  readonly muted: boolean;
  readonly height: number;
  readonly duration: number;
}

/** Locators and actions of our player on a page. */
export class PlayerView {
  readonly host: Locator;
  readonly video: Locator;
  readonly box: Locator;

  constructor(readonly page: Page) {
    this.host = page.locator("[data-boosty-boost-host]").first();
    this.video = this.host.locator("video.bb-video");
    this.box = this.host.locator(".bb-player");
  }

  state(): Promise<VideoState> {
    return this.video.evaluate((v: HTMLVideoElement) => ({
      time: v.currentTime,
      paused: v.paused,
      readyState: v.readyState,
      rate: v.playbackRate,
      volume: v.volume,
      muted: v.muted,
      height: v.videoHeight,
      duration: v.duration,
    }));
  }

  async time(): Promise<number> {
    return (await this.state()).time;
  }

  /** Presses the cover's play button. */
  async start(): Promise<void> {
    await this.host.locator(".bb-start").click();
  }

  /** Waits until the video plays past `seconds`. */
  async playsPast(seconds: number, timeout = 20_000): Promise<void> {
    await expect
      .poll(
        async () => {
          const s = await this.state();
          return !s.paused && s.time > seconds;
        },
        { timeout },
      )
      .toBe(true);
  }

  /** Seeks like the viewer: sets `currentTime` on our video. */
  async seek(seconds: number): Promise<void> {
    await this.video.evaluate((v: HTMLVideoElement, to) => {
      v.currentTime = to;
    }, seconds);
  }

  async press(key: string): Promise<void> {
    await this.box.focus();
    await this.page.keyboard.press(key);
  }

  overlay(): Locator {
    return this.host.locator(".bb-error");
  }

  toasts(): Locator {
    return this.host.locator(".bb-toast");
  }
}

/**
 * Chromium with the built extension, in a fresh profile.
 * Hermetic: every host name fails to resolve. Page, popup and worker requests
 * are routed to `FakeBoosty` before DNS; browser downloads are not routed,
 * so they fail offline instead of reaching the real CDN or GitHub.
 */
export async function launchExtension(hermetic = true): Promise<{
  context: BrowserContext;
  close: () => Promise<void>;
}> {
  const profile = mkdtempSync(join(tmpdir(), "bb-e2e-"));
  const context = await chromium.launchPersistentContext(profile, {
    // The full Chromium build: extensions need the new headless mode.
    channel: "chromium",
    headless: true,
    viewport: { width: 1280, height: 900 },
    acceptDownloads: true,
    args: [
      `--disable-extensions-except=${EXTENSION_DIR}`,
      `--load-extension=${EXTENSION_DIR}`,
      ...(hermetic ? ["--host-resolver-rules=MAP * ~NOTFOUND"] : []),
    ],
  });
  return {
    context,
    close: async () => {
      await context.close();
      rmSync(profile, { recursive: true, force: true });
    },
  };
}

interface Fixtures {
  boosty: FakeBoosty;
  worker: Worker;
  page: Page;
  player: PlayerView;
  /** Opens the test post and waits for our player's cover. */
  openPost: () => Promise<PlayerView>;
  /** Opens the extension popup in a new tab. */
  openPopup: () => Promise<Page>;
}

export const test = base.extend<Fixtures>({
  // One fresh profile per test; the fake world is routed before any page opens.
  // eslint-disable-next-line no-empty-pattern -- Playwright needs the object pattern
  boosty: async ({}, use) => {
    await use(new FakeBoosty());
  },
  context: async ({ boosty }, use) => {
    const { context, close } = await launchExtension();
    await boosty.install(context);
    await use(context);
    await close();
  },
  worker: async ({ context }, use) => {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
    await use(worker);
  },
  page: async ({ context }, use) => {
    const page = context.pages()[0] ?? (await context.newPage());
    await use(page);
  },
  player: async ({ page }, use) => {
    await use(new PlayerView(page));
  },
  openPost: async ({ page, player, worker }, use) => {
    await use(async () => {
      // The worker must be up so storage and downloads work from the start.
      expect(worker.url()).toContain(EXTENSION_ID);
      await page.goto(POST_URL);
      await expect(player.host.locator(".bb-start")).toBeVisible();
      return player;
    });
  },
  openPopup: async ({ context }, use) => {
    await use(async () => {
      const popup = await context.newPage();
      await popup.goto(`chrome-extension://${EXTENSION_ID}/popup.html`);
      return popup;
    });
  },
});

export { expect };
