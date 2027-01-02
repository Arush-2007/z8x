import { join } from "node:path";
import type { NextConfig } from "next";

export default {
  output: "standalone",
  outputFileTracingRoot: join(import.meta.dirname, "../.."),
  // Without this the browser asks for every logo again on every page.
  headers: async () => [
    {
      source: "/logos/:file",
      headers: [{ key: "Cache-Control", value: "public, max-age=86400" }],
    },
  ],
  transpilePackages: ["@z8x/core", "@z8x/adapters", "@z8x/nodes"],
} satisfies NextConfig;
