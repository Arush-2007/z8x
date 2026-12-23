import { execSync, spawn } from "node:child_process";
import pg from "pg";
import { prepareBuiltWeb } from "../../scripts/built-web";
import { fakeKms } from "../fake-kms";

/**
 * Starts the built web app on an empty database, with the same files and the
 * same command as its image. Run it from the root, with `serverEnv` set.
 */
const url = new URL(process.env.DATABASE_URL ?? "");
const name = url.pathname.slice(1);
url.pathname = "postgres";
const server = new pg.Client({ connectionString: url.href });
await server.connect();
await server.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
await server.end();
// Makes the database as well.
execSync("npm run db:migrate", { stdio: "ignore" });

const kms = await fakeKms();
const web = spawn(process.execPath, [prepareBuiltWeb()], {
  stdio: "inherit",
  env: { ...process.env, ...kms.env },
});
web.on("exit", (code) => process.exit(code ?? 1));
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => web.kill(signal));
}
