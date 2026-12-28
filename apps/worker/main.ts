import { randomUUID } from "node:crypto";
import { connectAdapters } from "@z8x/adapters";
import type { LoopContext } from "@z8x/core/contracts";
import { startEmailLoop } from "@z8x/core/emails";
import { startRunLoop } from "@z8x/core/engine";
import { startHistoryLoop } from "@z8x/core/history";
import { startSpreadsheetLoop } from "@z8x/core/spreadsheets";
import { startTableLoop } from "@z8x/core/tables";
import { startTriggerLoop } from "@z8x/core/triggers";
import { nodes } from "@z8x/nodes";

const appUrl = process.env.BETTER_AUTH_URL;
// The links in the emails lead there.
if (!appUrl) throw new Error("BETTER_AUTH_URL is not set");

const { adapters, close } = connectAdapters(process.env);
const context: LoopContext = { adapters, nodes, workerId: randomUUID() };
const loops = [
  startRunLoop(context),
  startTriggerLoop(context),
  startEmailLoop({ ...adapters, appUrl }),
  startHistoryLoop(context),
  startSpreadsheetLoop(context),
  startTableLoop(context),
];

// Keeps the program running even while neither loop has anything to wait for.
const keepAlive = setInterval(() => {}, 60_000);

const stop = () => {
  for (const loop of loops) loop.stop();
};
process.once("SIGTERM", stop);
process.once("SIGINT", stop);

console.log(
  `Worker ${context.workerId} started with ${nodes.all.length} nodes`,
);

// If a loop breaks, the worker hands over its work and exits with an error, so
// that Docker starts a new one.
for (const loop of loops) {
  loop.finished.catch((error) => {
    console.error(error);
    process.exitCode = 1;
    stop();
  });
}
await Promise.allSettled(loops.map((loop) => loop.finished));
clearInterval(keepAlive);
await close();
