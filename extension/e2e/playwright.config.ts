import { defineConfig } from "@playwright/test";

// E2E suite (roadmap step 17); separate from Vitest.
// Hermetic by default: `mise run ext:e2e`. Live smoke: `mise run ext:e2e:live`.
const live = process.env["E2E_LIVE"] === "1";
const ci = process.env["CI"] !== undefined;

export default defineConfig({
  testDir: ".",
  testMatch: live ? "live/**/*.spec.ts" : "specs/**/*.spec.ts",
  outputDir: "../test-results",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  workers: ci ? 2 : 4,
  retries: 0,
  forbidOnly: ci,
  reporter: ci
    ? [["list"], ["html", { outputFolder: "../playwright-report", open: "never" }]]
    : "list",
  use: {
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
});
