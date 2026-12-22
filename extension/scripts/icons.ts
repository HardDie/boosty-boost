// Renders the extension icon (`src/assets/icon.svg`) to the PNG sizes of the manifest.
// Runs with plain Node and Playwright's Chromium (`mise run ext:e2e:browsers` once):
//
//   mise run ext:icons   (node scripts/icons.ts)
//
// Outputs are committed: `public/icon/{16,32,48,128}.png` (ADR 011).
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { chromium } from "@playwright/test";

const ROOT = join(import.meta.dirname, "..");
const SIZES = [16, 32, 48, 128] as const;

const svg = readFileSync(join(ROOT, "src", "assets", "icon.svg"), "utf8");
const browser = await chromium.launch({ channel: "chromium" });
try {
  for (const size of SIZES) {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    await page.setContent(
      `<style>html,body{margin:0;background:transparent}svg{display:block;width:${String(size)}px;height:${String(size)}px}</style>${svg}`,
    );
    await page.screenshot({
      path: join(ROOT, "public", "icon", `${String(size)}.png`),
      omitBackground: true,
    });
    await page.close();
  }
} finally {
  await browser.close();
}
