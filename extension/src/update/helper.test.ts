import { describe, expect, it } from "vitest";

import { unavailableHelper } from "./helper";

describe("unavailableHelper", () => {
  it("is never available", async () => {
    await expect(unavailableHelper.isHelperAvailable()).resolves.toBe(false);
  });

  it("refuses updates", async () => {
    await expect(
      unavailableHelper.requestUpdate({ version: "1.0.0", assetUrl: "https://github.com/x.zip" }),
    ).resolves.toEqual({ ok: false, message: "The update helper is not installed." });
  });
});
