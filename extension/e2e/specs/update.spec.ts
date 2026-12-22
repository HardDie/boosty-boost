import { chromeZipName } from "../../src/update/github";
import { expect, test } from "../support/fixtures";

const LATEST = "9.9.9";

test("UC-10/12 popup shows the update and guides a manual update without the helper", async ({
  boosty,
  openPopup,
  worker,
}) => {
  const zip = chromeZipName(LATEST);
  boosty.release = {
    tag_name: `v${LATEST}`,
    name: `v${LATEST}`,
    body: "E2E release notes",
    html_url: `https://github.com/HardDie/boosty-boost/releases/tag/v${LATEST}`,
    assets: [
      {
        name: zip,
        browser_download_url: `https://github.com/HardDie/boosty-boost/releases/download/v${LATEST}/${zip}`,
      },
    ],
  };
  const popup = await openPopup();
  await expect(popup.locator("#helper-status")).toHaveText("Update helper: not installed");
  // The worker may have checked before the fake release existed; check again.
  await popup.locator("#check-now").click();
  await expect(popup.locator("#status")).toHaveText(`Update available: v${LATEST}`);
  await expect(popup.locator("#changelog")).toHaveText("E2E release notes");
  await expect(popup.locator("#helper-hint")).toBeVisible();

  await popup.locator("#update").click();
  await expect(popup.locator("#guided-steps")).toBeVisible();
  await expect(popup.locator("#guided-steps li")).toHaveCount(2);
  // The browser itself fetches the zip; the resolver rule keeps it off the network.
  await expect
    .poll(() => worker.evaluate(async () => (await chrome.downloads.search({})).map((d) => d.url)))
    .toEqual([boosty.release.assets[0]?.browser_download_url]);
});

test("UC-10 popup says up to date when the repository has no release", async ({ openPopup }) => {
  const popup = await openPopup();
  await popup.locator("#check-now").click();
  await expect(popup.locator("#status")).toHaveText("Up to date (no releases yet).");
  await expect(popup.locator("#update")).toHaveCount(0);
});
