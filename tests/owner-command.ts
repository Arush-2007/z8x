import { spawn } from "node:child_process";
import { until } from "./engine/setup";

/**
 * Runs one of the owner's commands as `npm run` does, and types these lines. What
 * `meanwhile` does happens before the last one is typed.
 */
export async function ownerCommand(
  databaseUrl: string,
  name: string,
  typed: string[],
  meanwhile: () => Promise<unknown> = async () => {},
) {
  const program = spawn(
    process.execPath,
    ["node_modules/tsx/dist/cli.mjs", `scripts/owner/${name}.ts`],
    { env: { ...process.env, DATABASE_URL: databaseUrl } },
  );
  let said = "";
  program.stdout.on("data", (data) => {
    said += data;
  });
  program.stderr.on("data", (data) => {
    said += data;
  });
  const closed = new Promise((resolve) => program.on("close", resolve));
  const lines = typed.map((line) => `${line}\n`);
  const last = lines.pop() ?? "";
  program.stdin.write(lines.join(""));
  if (last === "yes\n") {
    await until(async () => said.includes("Save this?"), 20_000);
  }
  await meanwhile();
  program.stdin.end(last);
  return { said: await closed.then(() => said), code: await closed };
}
