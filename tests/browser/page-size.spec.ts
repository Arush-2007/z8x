import type { Page } from "@playwright/test";
import { addWorkflow, draftOf, expect, test } from "./setup";

/**
 * The most JavaScript a page may download, in thousands of bytes, compressed as
 * the browser gets it. It counts everything until the page is quiet, so also
 * what Next.js loads ahead for the links.
 */
const limits = { "/login": 185, "/workflows": 245 };
const EDITOR_LIMIT = 250;

for (const [path, limit] of Object.entries(limits)) {
  test(`${path} downloads at most ${limit} kB of JavaScript`, async ({
    page,
    signedIn,
  }) => {
    const opened = path === "/login" ? page : await signedIn("size");
    const bytes = await downloadedJavaScript(opened, path);
    console.log(`${path}: ${Math.round(bytes / 1000)} kB of JavaScript`);
    expect(bytes).toBeGreaterThan(0);
    expect(bytes / 1000).toBeLessThanOrEqual(limit);
  });
}

test(`the editor downloads at most ${EDITOR_LIMIT} kB of JavaScript`, async ({
  signedIn,
  database,
}) => {
  const page = await signedIn("large");
  const draft = draftOf(
    [
      ["a", "manual-trigger", "MANUAL_TRIGGER_1"],
      ["b", "condition", "CONDITION_1"],
      ["c", "http-request", "HTTP_REQUEST_1"],
    ],
    ["a > b", "b:true > c"],
  );
  const { path } = await addWorkflow(database, "large", draft);
  const bytes = await downloadedJavaScript(page, path);
  console.log(`The editor: ${Math.round(bytes / 1000)} kB of JavaScript`);
  await expect(page.getByText("HTTP_REQUEST_1")).toBeVisible();
  expect(bytes / 1000).toBeLessThanOrEqual(EDITOR_LIMIT);
});

async function downloadedJavaScript(page: Page, path: string): Promise<number> {
  const browser = await page.context().newCDPSession(page);
  const scripts = new Set<string>();
  let bytes = 0;
  browser.on("Network.responseReceived", ({ requestId, response }) => {
    if (response.mimeType.includes("javascript")) scripts.add(requestId);
  });
  browser.on("Network.loadingFinished", ({ requestId, encodedDataLength }) => {
    if (scripts.has(requestId)) bytes += encodedDataLength;
  });
  await browser.send("Network.enable");
  await page.goto(path, { waitUntil: "networkidle" });
  return bytes;
}
