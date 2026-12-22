import type { Page } from "@playwright/test";
import { expect, test } from "./setup";

/**
 * The most JavaScript a page may download, in thousands of bytes, compressed as
 * the browser gets it. It counts everything until the page is quiet, so also
 * what Next.js loads ahead for the links.
 */
const limits = { "/login": 185, "/workflows": 245 };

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
