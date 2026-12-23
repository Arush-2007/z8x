import { execFile } from "node:child_process";
import { rm, writeFile } from "node:fs/promises";
import { test } from "vitest";

/** Adds one file with one import, and returns what the layer check reports. */
async function check(file: string, importLine: string): Promise<string> {
  await writeFile(file, `${importLine}\n`);
  try {
    return await new Promise((resolve) => {
      execFile(
        "npx",
        ["depcruise", "--config", ".dependency-cruiser.mjs", file],
        (error, stdout) => resolve(error ? stdout : "allowed"),
      );
    });
  } finally {
    await rm(file);
  }
}

// Each one starts a program, which takes seconds while the other tests run.
const timeout = 30_000;

test.concurrent.for([
  ["core", 'import "@z8x/adapters";', "core-stands-alone"],
  [
    "core",
    'import type {} from "@z8x/adapters/postgres";',
    "core-stands-alone",
  ],
  [
    "core",
    'export const a = import("../../adapters/aws");',
    "core-stands-alone",
  ],
  [
    "core",
    'import "../../adapters/postgres/generated/client";',
    "core-stands-alone",
  ],
  ["core", 'import "@z8x/nodes";', "core-stands-alone"],
  ["core", 'import "../../../apps/worker/main";', "core-stands-alone"],
  ["core", 'import "pg";', "core-uses-only-zod-and-cron-parser"],
  [
    "core",
    'import type { Client } from "pg";',
    "core-uses-only-zod-and-cron-parser",
  ],
  [
    "core",
    'export const a = import("@prisma/client");',
    "core-uses-only-zod-and-cron-parser",
  ],
  ["core", 'import "vitest";', "core-uses-only-zod-and-cron-parser"],
  ["core", 'import "zod";', "allowed"],
  ["core", 'import "cron-parser";', "allowed"],
  ["node", 'import "@z8x/adapters/http";', "nodes-import-only-core"],
  ["node", 'import "zod";', "nodes-import-only-core"],
  ["node", 'import "vitest";', "nodes-import-only-core"],
  ["node", 'import "node:fs";', "nodes-import-only-core"],
  ["node", 'import "../index";', "nodes-import-only-core"],
  ["node", 'import "@z8x/core/node-format";', "allowed"],
  ["node", 'import "./index";', "allowed"],
  ["node", 'import "../switch";', "nodes-import-only-core"],
  ["node", 'import "../shared/google-sheets/connection";', "allowed"],
  ["shared", 'import "../../format-text";', "nodes-import-only-core"],
  ["shared", 'import "@z8x/adapters/http";', "nodes-import-only-core"],
  ["shared", 'import "@z8x/core/node-format";', "allowed"],
  [
    "core",
    'import "../../nodes/shared/google-sheets/connection";',
    "core-stands-alone",
  ],
  ["web", 'import "@z8x/adapters";', "only-the-worker-opens-logins"],
  [
    "web",
    'import "@z8x/adapters/postgres/connections";',
    "only-the-worker-opens-logins",
  ],
  ["web", 'import "@z8x/adapters/local";', "only-the-worker-opens-logins"],
  ...["master-key", "vault", "envelope"].map(
    (file) =>
      [
        "web",
        `import "../../../packages/adapters/keys/${file}";`,
        "only-the-worker-opens-logins",
      ] as const,
  ),
  ["web", 'import "@z8x/adapters/keys";', "allowed"],
  [
    "web",
    'import "@z8x/adapters/postgres/owner";',
    "only-commands-see-every-workspace",
  ],
] as const)(
  "%s: %s → %s",
  { timeout },
  async ([layer, line, expected], { expect }) => {
    const folder = {
      core: "packages/core/engine",
      node: "packages/nodes/format-text",
      shared: "packages/nodes/shared/google-sheets",
      web: "apps/web/lib",
    }[layer];
    const name = `layer-check-${crypto.randomUUID()}.ts`;
    expect(await check(`${folder}/${name}`, line)).toContain(expected);
  },
);
