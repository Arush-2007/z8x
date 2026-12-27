import type { SavedError } from "../contracts/items";
import type { Loop, LoopContext } from "../contracts/loop";
import type { ClaimedCheck, DueSchedule } from "../contracts/trigger-store";
import { limitOf, limits, planOf } from "../limits";
import { type Failure, failureOf } from "../node-format/errors";
import { removeFilesOfDeletedRuns } from "./deleted-runs";
import { duplicateKey } from "./duplicate-key";
import { look } from "./look";
import { messageOf } from "./message";
import { removeOldRuns } from "./old-runs";
import { repeat } from "./repeat";
import { nextTime } from "./schedule";
import { within } from "./timeout";

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

const EVERY = { look: SECOND, alive: 15 * SECOND, removeOld: HOUR };
const SCHEDULES_AT_ONCE = 100;
/** Longer than a look may take, so no other worker takes it while it goes on. */
const CLAIM_CHECK_MS = limits.secondsPerCheck * SECOND + 30 * SECOND;
/** Failing checks wait longer each time, up to this. */
const LONGEST_DELAY_MS = 15 * MINUTE;

/**
 * Starts scheduled runs, and looks at watched resources. A database that cannot
 * be reached does not end the loop: it goes on when the database is back.
 */
export function startTriggerLoop(context: LoopContext): Loop {
  const { triggers } = context.adapters;
  const checks = new Checks(context);
  let isStopping = false;
  const jobs = [
    repeat(EVERY.look, "start schedules", () => startSchedules(context)),
    repeat(EVERY.look, "start checks", () => checks.takeMore()),
    repeat(EVERY.alive, "say that the worker is alive", () =>
      triggers.workerAlive(context.workerId),
    ),
    repeat(EVERY.removeOld, "remove old rows", () => triggers.removeOld()),
    repeat(EVERY.removeOld, "remove old runs", () =>
      removeOldRuns(context.adapters, () => isStopping),
    ),
    repeat(EVERY.removeOld, "remove files of deleted workflows", () =>
      removeFilesOfDeletedRuns(context.adapters, () => isStopping),
    ),
  ];
  return {
    finished: Promise.all(jobs.map((job) => job.finished)).then(() =>
      checks.handBack(),
    ),
    stop() {
      isStopping = true;
      for (const job of jobs) job.stop();
    },
  };
}

async function startSchedules(context: LoopContext): Promise<void> {
  const { triggers } = context.adapters;
  let due: DueSchedule[];
  do {
    due = await triggers.dueSchedules(SCHEDULES_AT_ONCE);
    if (due.length === 0) return;
    await triggers.startSchedules(
      await Promise.all(due.map((schedule) => nextStart(schedule, context))),
    );
  } while (due.length === SCHEDULES_AT_ONCE);
}

/** The next time counts from now, so a schedule missed many times runs once. */
async function nextStart(schedule: DueSchedule, { nodes }: LoopContext) {
  const { id: triggerId, dueAt, timeZone } = schedule;
  // The database decided that it is due, and its clock may be a little ahead.
  const now = new Date(Math.max(Date.now(), dueAt.getTime()));
  try {
    const node = nodes.find(schedule.type, schedule.version);
    if (node?.start?.kind !== "schedule") {
      throw new Error(`${schedule.type} is not a schedule`);
    }
    const settings = node.start.schedule(node.input.parse(schedule.settings));
    const time = dueAt.toISOString();
    return {
      triggerId,
      dueAt,
      timeZone,
      nextRunAt: nextTime(settings, timeZone, now),
      run: {
        triggerId,
        items: [node.output.parse({ time })],
        duplicateKey: await duplicateKey(triggerId, [time]),
        depth: 0,
      },
    };
  } catch (error) {
    // Publishing refuses such a schedule, so this is a mistake of ours. The
    // others must not wait for it.
    console.error(`Schedule ${triggerId} cannot start:`, messageOf(error));
    const nextRunAt = new Date(now.getTime() + HOUR);
    return { triggerId, dueAt, timeZone, nextRunAt, run: null };
  }
}

/** The checks this worker is busy with. They have slots of their own. */
class Checks {
  private readonly held = new Set<ClaimedCheck>();

  constructor(private readonly context: LoopContext) {}

  async takeMore(): Promise<void> {
    const atMost = limits.checksAtOncePerWorker - this.held.size;
    if (atMost === 0) return;
    const checks = await this.context.adapters.triggers.claimChecks({
      workerId: this.context.workerId,
      atMost,
      atMostPerConnection: limits.checksAtOncePerConnection,
      claimForMs: CLAIM_CHECK_MS,
    });
    for (const check of checks) {
      this.held.add(check);
      this.finish(check).catch((error) => {
        // Its claim runs out, and then it is looked at again.
        console.error(
          `Check ${check.checkId} was not saved:`,
          messageOf(error),
        );
        this.held.delete(check);
      });
    }
  }

  /** Nothing is lost: what was last seen has not changed. */
  async handBack(): Promise<void> {
    const claims = [...this.held];
    this.held.clear();
    if (claims.length === 0) return;
    try {
      await this.context.adapters.triggers.releaseChecks(claims);
    } catch (error) {
      console.error("Checks were not handed back:", messageOf(error));
    }
  }

  private async finish(check: ClaimedCheck): Promise<void> {
    const { adapters, nodes } = this.context;
    const { triggers } = adapters;
    let result: Awaited<ReturnType<typeof look>>;
    try {
      result = await within(
        limits.secondsPerCheck * SECOND,
        look(check, adapters, nodes),
      );
    } catch (error) {
      if (!this.held.has(check)) return;
      const failure = failureOf(error, "read");
      await triggers.failCheck(check, {
        error: savedError(failure, error),
        nextCheckInMs: delayAfter(failure, check),
      });
      this.held.delete(check);
      return;
    }
    // Handed back while it went on.
    if (!this.held.has(check)) return;
    const { problem } = result;
    await triggers.saveCheck(check, {
      ...result,
      problem: problem ? { kind: "permanent", message: problem } : null,
      nextCheckInMs: usualDelay(check),
    });
    this.held.delete(check);
  }
}

/**
 * As often as the plan allows. Less often when one round over everything that the
 * account watches takes more calls than its checks may make in that time.
 */
function usualDelay({ plan, app, callsPerRound }: ClaimedCheck): number {
  const perMinute = limitOf(limits.checkCallsPerMinutePerConnection, app);
  return (
    Math.max(
      limits.minutesBetweenChecks[planOf(plan)],
      callsPerRound / perMinute,
    ) * MINUTE
  );
}

/**
 * Never sooner than usual, and later each time it fails. Only a look that was
 * too much for the app at that moment is due again as soon as there is room, or
 * the same resources could be the ones to wait every time.
 */
function delayAfter(failure: Failure, check: ClaimedCheck): number {
  const usual = usualDelay(check);
  const growing = Math.max(
    usual,
    Math.min(usual * 2 ** check.failures, LONGEST_DELAY_MS),
  );
  if (failure.kind !== "busy") return growing;
  return check.failures === 0
    ? failure.retryAfterMs
    : Math.max(growing, failure.retryAfterMs);
}

function savedError(failure: Failure, error: unknown): SavedError {
  return { kind: failure.kind, message: messageOf(error) };
}
