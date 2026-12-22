import { describe, expect, it } from "vitest";

import { unavailableHelper } from "./helper";

describe("unavailableHelper", () => {
  it("is never installed", async () => {
    await expect(unavailableHelper.status()).resolves.toEqual({ kind: "not-installed" });
  });

  it("refuses updates", async () => {
    await expect(unavailableHelper.requestUpdate("1.0.0", () => undefined)).resolves.toEqual({
      ok: false,
      code: "not_installed",
      message: "The update helper is not installed.",
    });
  });
});
