import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { BrowserContext, Request, Route } from "@playwright/test";

import { type CdnRequest, type FaultHook, kindOf, serveCdn, testDuration } from "./cdn";

const SRC = join(import.meta.dirname, "..", "..", "src");

export const BLOG = "pixel_devil";
export const POST_ID = "26c93455-3a76-4c9a-b0a1-d4dbb3ab22e9";
export const VIDEO_ID = "46fdb24a-90f0-4f79-ba2d-3f2afe2cbc1a";
export const SECOND_POST_ID = "f6a7e4a7-5559-48ca-8191-37830a86e764";
export const SECOND_VIDEO_ID = "e61e41f3-7fd4-4387-a9fe-783f791f1d87";
export const POST_URL = `https://boosty.to/${BLOG}/posts/${POST_ID}`;
export const FEED_URL = `https://boosty.to/${BLOG}`;
export const CLIENT_ID = "e2e00000-0000-4000-8000-000000000001";
/** Fake viewer token of the `auth` cookie (roadmap step 26). */
export const FAKE_TOKEN = "e2e-fake-access-token";

/** One captured Boosty stat request (ADR 009, items 8 and 9). */
export interface StatRequest {
  readonly kind: "timecode" | "client-info";
  readonly path: string;
  readonly method: string;
  readonly body: URLSearchParams;
  readonly headers: Record<string, string>;
  readonly time: number;
}

/** A GitHub release as `releases/latest` returns it. */
export interface FakeRelease {
  readonly tag_name: string;
  readonly name: string;
  readonly body: string;
  readonly html_url: string;
  readonly assets: { name: string; browser_download_url: string }[];
}

/**
 * Shim of Boosty's own player: a `<video>` in an open shadow root, as
 * `vk-video-player` builds it. The extension hides and restores it.
 */
const ORIGINAL_PLAYER_SHIM = `
<script>
  localStorage.setItem("_clientId", ${JSON.stringify(CLIENT_ID)});
  for (const holder of document.querySelectorAll(".shadow-root-container")) {
    const video = document.createElement("video");
    video.className = "original-video";
    video.muted = false;
    holder.attachShadow({ mode: "open" }).append(video);
  }
</script>`;

function page(fixture: string): string {
  const html = readFileSync(join(SRC, "page", "__fixtures__", fixture), "utf8");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Boosty</title></head><body>${html}${ORIGINAL_PLAYER_SHIM}</body></html>`;
}

/** The sanitized anonymous answer of a paid post (`hasAccess: false`). */
function noAccessJson(postId: string): unknown {
  const raw = readFileSync(join(SRC, "boosty", "__fixtures__", "post-no-access.json"), "utf8");
  return { ...(JSON.parse(raw) as object), id: postId };
}

function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers()["origin"];
  return origin === undefined
    ? { "access-control-allow-origin": "*" }
    : {
        "access-control-allow-origin": origin,
        "access-control-allow-credentials": "true",
        vary: "Origin",
      };
}

/**
 * Hermetic stand-in for boosty.to, api.boosty.to, the OK CDN and GitHub.
 * Every request of the context goes through it; unknown hosts get 404.
 */
export class FakeBoosty {
  readonly cdn: CdnRequest[] = [];
  readonly stats: StatRequest[] = [];
  /** Post API calls, in order; each one signs links with a new generation. */
  readonly postCalls: string[] = [];
  /** `Authorization` header of each post API call; undefined when none came. */
  readonly postAuth: (string | undefined)[] = [];
  /**
   * Paid posts: links only for `Authorization: Bearer <token>`.
   * Other calls get the anonymous answer (`hasAccess: false`, empty `data`).
   */
  paidToken: string | undefined;
  /** Media faults; return undefined to serve normally. */
  fault: FaultHook | undefined;
  /** Delay before a CDN answer, ms (a slow server); undefined answers at once. */
  latency: ((request: CdnRequest) => number) | undefined;
  /** Link generations whose media gets 403 (expired links). */
  readonly expired = new Set<number>();
  /** Saved Boosty position (`timeCode`) the post API returns. */
  timeCode = 0;
  /** Player URL kinds dropped from the post API (fallback tests). */
  readonly dropUrls = new Set<string>();
  /** `releases/latest`; undefined answers 404 (no release). */
  release: FakeRelease | undefined;

  async install(context: BrowserContext): Promise<void> {
    await context.route(/^https?:\/\//, (route) => this.handle(route));
  }

  private async handle(route: Route): Promise<void> {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "OPTIONS") {
      const asked = request.headers()["access-control-request-headers"] ?? "";
      await route.fulfill({
        status: 204,
        headers: {
          ...corsHeaders(request),
          "access-control-allow-methods": "GET, POST, PUT, OPTIONS",
          "access-control-allow-headers": asked,
        },
      });
      return;
    }
    if (url.hostname === "boosty.to") {
      await this.site(route, url);
    } else if (url.hostname === "api.boosty.to") {
      await this.api(route, url);
    } else if (/^vd\d+\.okcdn\.ru$/.test(url.hostname)) {
      await this.media(route, url);
    } else if (url.hostname === "api.github.com") {
      await this.github(route, url);
    } else if (url.hostname === "github.com" && url.pathname.endsWith(".zip")) {
      await route.fulfill({ status: 200, contentType: "application/zip", body: Buffer.alloc(64) });
    } else {
      await route.fulfill({ status: 404, contentType: "text/plain", body: "not in the e2e world" });
    }
  }

  private async site(route: Route, url: URL): Promise<void> {
    const path = url.pathname.replace(/\/$/, "");
    if (path === `/${BLOG}/posts/${POST_ID}`) {
      await route.fulfill({ status: 200, contentType: "text/html", body: page("post-page.html") });
    } else if (path === `/${BLOG}`) {
      await route.fulfill({ status: 200, contentType: "text/html", body: page("feed.html") });
    } else {
      await route.fulfill({ status: 404, contentType: "text/html", body: "<p>not found</p>" });
    }
  }

  /** The sanitized post fixture, with links signed for this call and the test length. */
  postJson(postId: string): unknown {
    const generation = this.postCalls.length;
    const raw = readFileSync(join(SRC, "boosty", "__fixtures__", "post-public.json"), "utf8")
      .replaceAll(/sig=FAKE_SIG_(\d+)/g, `sig=E2E${String(generation)}_$1`)
      .replaceAll(POST_ID, postId)
      .replaceAll(VIDEO_ID, postId === POST_ID ? VIDEO_ID : SECOND_VIDEO_ID);
    const post = JSON.parse(raw) as {
      data: {
        type: string;
        duration?: number;
        timeCode?: number;
        playerUrls?: { type: string; url: string }[];
      }[];
    };
    for (const block of post.data) {
      if (block.type === "ok_video") {
        block.duration = testDuration();
        block.timeCode = this.timeCode;
        block.playerUrls = (block.playerUrls ?? []).map((item) =>
          this.dropUrls.has(item.type) ? { ...item, url: "" } : item,
        );
      }
    }
    return post;
  }

  private async api(route: Route, url: URL): Promise<void> {
    const request = route.request();
    const cors = corsHeaders(request);
    const post = /^\/v1\/blog\/([^/]+)\/post\/([^/]+)\/?$/.exec(url.pathname);
    if (post !== null && request.method() === "GET") {
      const postId = post[2] ?? "";
      const known = postId === POST_ID || postId === SECOND_POST_ID;
      const auth = request.headers()["authorization"];
      const allowed = this.paidToken === undefined || auth === `Bearer ${this.paidToken}`;
      const body = !known
        ? "{}"
        : JSON.stringify(allowed ? this.postJson(postId) : noAccessJson(postId));
      this.postCalls.push(postId);
      this.postAuth.push(auth);
      await route.fulfill({
        status: known ? 200 : 404,
        contentType: "application/json",
        headers: cors,
        body,
      });
      return;
    }
    const timecode = /^\/v1\/viewstat\/video\/[^/]+\/timecode\/$/.test(url.pathname);
    const clientInfo = url.pathname === "/v1/stat/founder_client_info/";
    if (timecode || clientInfo) {
      this.stats.push({
        kind: timecode ? "timecode" : "client-info",
        path: url.pathname,
        method: request.method(),
        body: new URLSearchParams(request.postData() ?? ""),
        headers: request.headers(),
        time: Date.now(),
      });
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: cors,
      body: "{}",
    });
  }

  private async media(route: Route, url: URL): Promise<void> {
    const request = route.request();
    const headers = request.headers();
    const record: CdnRequest = {
      url,
      kind: kindOf(url),
      method: request.method(),
      bytes: url.searchParams.get("bytes"),
      range: headers["range"] ?? null,
      cookie: headers["cookie"] !== undefined,
      authorization: headers["authorization"] !== undefined,
      time: Date.now(),
    };
    this.cdn.push(record);
    const generation = /^E2E(\d+)_/.exec(url.searchParams.get("sig") ?? "")?.[1];
    const expired = generation !== undefined && this.expired.has(Number(generation));
    const delay = this.latency?.(record) ?? 0;
    if (delay > 0) {
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
    const response = serveCdn(record, expired ? 403 : this.fault?.(record));
    if (response.abort === true) {
      await route.abort("connectionreset");
      return;
    }
    await route.fulfill({
      status: response.status,
      contentType: response.contentType,
      body: response.body,
      headers: { ...corsHeaders(request), ...response.headers },
    });
  }

  private async github(route: Route, url: URL): Promise<void> {
    if (
      url.pathname === "/repos/HardDie/boosty-boost/releases/latest" &&
      this.release !== undefined
    ) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(this.release),
      });
      return;
    }
    await route.fulfill({
      status: 404,
      contentType: "application/json",
      body: '{"message":"Not Found"}',
    });
  }

  /** Media (`ct=11|12`) requests so far. */
  segments(): CdnRequest[] {
    return this.cdn.filter((r) => r.kind === "video" || r.kind === "audio");
  }

  timecodes(): string[] {
    return this.stats
      .filter((s) => s.kind === "timecode")
      .map((s) => s.body.get("time_code") ?? "");
  }

  /** Every `action` of the client stats sent so far. */
  actions(): string[] {
    return this.stats
      .filter((s) => s.kind === "client-info")
      .flatMap((s) => {
        const data = JSON.parse(s.body.get("data") ?? "[]") as
          { action?: string } | { action?: string }[];
        return (Array.isArray(data) ? data : [data]).map((item) => item.action ?? "");
      });
  }
}
