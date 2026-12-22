import { join } from "node:path";
import type { NextConfig } from "next";

export default {
  output: "standalone",
  outputFileTracingRoot: join(import.meta.dirname, "../.."),
  transpilePackages: ["@z8x/core", "@z8x/adapters", "@z8x/nodes"],
} satisfies NextConfig;
