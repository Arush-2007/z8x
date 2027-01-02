// Bundles the worker and every package it uses into one file, and the thread for
// customer code into a second one next to it. The owner's commands come along,
// because only the server can reach its database.
// `node build.mjs <program> <folder>` bundles another program the same way, so
// that a test can try it.
import { join } from "node:path";
import { build } from "esbuild";

const here = import.meta.dirname;
const [program, folder = join(here, "dist")] = process.argv.slice(2);
const command = (name) => join(here, `../../scripts/owner/${name}.ts`);

await build({
  entryPoints: {
    main: program ?? join(here, "main.ts"),
    // `packages/adapters/sandbox/index.ts` starts it by this name.
    "sandbox-thread": join(here, "../../packages/adapters/sandbox/thread.ts"),
    ...(!program && {
      "plan-set": command("plan-set"),
      "payment-add": command("payment-add"),
      "customer-delete": command("customer-delete"),
    }),
  },
  outdir: folder,
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  sourcemap: true,
  // Some packages still call `require`, which ES modules do not have.
  banner: {
    js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);',
  },
});
