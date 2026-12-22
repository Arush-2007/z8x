import type { TriggerStore } from "../contracts/trigger-store";
import { messageOf } from "./message";
import { within } from "./timeout";

const DATABASE_TIMEOUT_MS = 5_000;
const WORKER_QUIET_SECONDS = 120;
const WAITING_TOO_LONG_MS = 30_000;

/** What is wrong with the platform right now. Empty when all is well. */
export async function problemsNow(
  triggers: Pick<TriggerStore, "health">,
): Promise<string[]> {
  let health: Awaited<ReturnType<TriggerStore["health"]>>;
  try {
    health = await within(
      DATABASE_TIMEOUT_MS,
      triggers.health({ waitingTooLongMs: WAITING_TOO_LONG_MS }),
    );
  } catch (error) {
    console.error("The health check failed:", messageOf(error));
    return ["The database cannot be reached"];
  }
  const { secondsSinceWorkerWasAlive: quiet, runsLeftWaiting } = health;
  const problems: string[] = [];
  if (quiet === null || quiet > WORKER_QUIET_SECONDS) {
    problems.push("No worker has been alive for 2 minutes");
  }
  if (runsLeftWaiting > 0) {
    problems.push("A run that is free to start has waited over 30 seconds");
  }
  return problems;
}
