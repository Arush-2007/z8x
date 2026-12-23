import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { prepareBuiltWeb } from "./built-web";

/**
 * `npm start`: runs the built web app and worker on this computer, to see how fast
 * they are for customers. Only this computer can open them.
 *
 * They have their own address and secrets, because production refuses the examples
 * in `.env`. With another host than `localhost`, signing in here does not sign
 * anybody out of `npm run dev`.
 */
const HOST = "127.0.0.1";
const PORT = "3001";
const address = `http://${HOST}:${PORT}`;
const newSecret = () => randomBytes(32).toString("hex");

if (existsSync(".env")) process.loadEnvFile(".env");
const env = {
  ...process.env,
  NODE_ENV: "production" as const,
  HOSTNAME: HOST,
  PORT,
  BETTER_AUTH_URL: address,
  BETTER_AUTH_SECRET: newSecret(),
  WEBHOOK_SECRET_KEY: newSecret(),
  WEBHOOK_DIRECT_URL: address,
  WEBHOOK_INBOX_URL: address,
};

const start = (...args: string[]) =>
  spawn(process.execPath, args, { env, stdio: "inherit" });
// The same commands as in the two images.
const programs = [
  start(prepareBuiltWeb()),
  start("--enable-source-maps", "apps/worker/dist/main.js"),
];
const stop = () => {
  for (const program of programs) program.kill();
};
for (const program of programs) {
  program.on("exit", (code) => {
    process.exitCode ||= code ?? 0;
    // One without the other is of no use.
    stop();
  });
}
// Ctrl+C reaches both programs by itself. This one waits until they have ended.
process.on("SIGINT", () => {});
process.on("SIGTERM", stop);

console.log(`Open ${address} and sign in again. Ctrl+C stops it.`);
