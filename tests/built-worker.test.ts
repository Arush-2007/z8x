import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { expect, onTestFinished, test } from "vitest";

const run = promisify(execFile);

/**
 * The image holds only the built files, so they must work in a folder without
 * the repository or `node_modules`.
 */
test("customer code runs in the built worker, and the program can end", async () => {
  const folder = await mkdtemp(join(tmpdir(), "z8x-worker-"));
  onTestFinished(() => rm(folder, { recursive: true }));
  const program = join(folder, "program.ts");
  await writeFile(
    program,
    `import { connectAdapters } from ${JSON.stringify(resolve("packages/adapters/index.ts"))};
     const { adapters, close } = connectAdapters({ DATABASE_URL: "postgresql://unused" });
     const { output } = await adapters.code.run({
       code: "return input.n * 2", input: { n: 21 }, timeoutMs: 1000, memoryMb: 64,
     });
     console.log(output);
     await close();`,
  );
  await run("node", ["apps/worker/build.mjs", program, join(folder, "dist")]);
  await rm(program);

  const { stdout } = await run("node", ["main.js"], {
    cwd: join(folder, "dist"),
    timeout: 10_000,
  });
  expect(stdout).toBe("42\n");
}, 30_000);
