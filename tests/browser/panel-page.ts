import { resolve } from "node:path";
import tailwind from "@tailwindcss/postcss";
import { describeNodes } from "@z8x/core/node-format";
import { nodes } from "@z8x/nodes";
import { createServer } from "vite";
import { address, PANEL_PORT } from "./settings";

/**
 * Serves the page with only the settings panels. Everything else that it asks for
 * comes from the web app, which must be running:
 *
 *   npx tsx tests/browser/panel-page.ts
 *
 * `WEB` is the address of the web app, such as http://localhost:3000.
 */
const web = process.env.WEB ?? address;
const root = resolve("apps/web/editor/panel/test-page");
const server = await createServer({
  configFile: false,
  root,
  cacheDir: resolve("node_modules/.cache/panel-page"),
  css: { postcss: { plugins: [tailwind({ base: resolve("apps/web") })] } },
  server: {
    port: PANEL_PORT,
    strictPort: true,
    hmr: false,
    fs: { allow: [resolve(".")] },
    proxy: { "/api": web, "/logos": web },
  },
  plugins: [
    {
      name: "nodes",
      transformIndexHtml: () => [
        {
          tag: "script",
          children: `window.nodes = ${JSON.stringify(describeNodes(nodes)).replaceAll("<", "\\u003c")}`,
          injectTo: "head-prepend",
        },
      ],
    },
  ],
});
await server.listen();
