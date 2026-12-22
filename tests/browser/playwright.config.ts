import { existsSync } from "node:fs";
import { defineConfig } from "@playwright/test";
import { address, panelPage, serverEnv } from "./settings";

if (existsSync(".env")) process.loadEnvFile(".env");

/** `npm run test:browser` builds the web app and starts it as its image does. */
export default defineConfig({
  forbidOnly: Boolean(process.env.CI),
  fullyParallel: true,
  outputDir: "../../node_modules/.cache/playwright",
  reporter: "list",
  use: {
    baseURL: address,
    // The size of the pictures of the original.
    viewport: { width: 1440, height: 900 },
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
  },
  webServer: [
    {
      command: "npx tsx tests/browser/server.ts",
      cwd: "../..",
      url: `${address}/login`,
      timeout: 60_000,
      env: serverEnv(),
    },
    {
      command: "npx tsx tests/browser/panel-page.ts",
      cwd: "../..",
      url: panelPage,
      timeout: 60_000,
    },
  ],
});
