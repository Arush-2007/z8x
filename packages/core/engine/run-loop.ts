import type { Loop, LoopContext } from "../contracts/loop";
import type { ClaimedRun } from "../contracts/run-store";
import { type Engine, executeRun } from "./run";
import { defaultSettings, type EngineSettings } from "./settings";
import { sleep } from "./time";

/** Takes runs from the queue and runs their steps, many at the same time. */
export function startRunLoop(
  { adapters, nodes, workerId }: LoopContext,
  changedSettings: Partial<EngineSettings> = {},
): Loop {
  const settings = { ...defaultSettings, ...changedSettings };
  const { runs } = adapters;
  const stopping = new AbortController();
  const engine: Engine = {
    adapters,
    nodes,
    settings,
    versions: new Map(),
    stopping: stopping.signal,
  };
  /** The runs this worker has now. */
  const active = new Map<string, Promise<void>>();

  let alarm = new AbortController();
  /** Makes the loop look for work now instead of at the next second. */
  const wake = () => alarm.abort();

  const start = (claim: ClaimedRun, claimedAt: number) => {
    // A frozen worker can take back its own run while its first copy still goes
    // on, because a claim is proved by the worker's id alone. The second copy
    // waits for the first. If that one ended the run, there is nothing to load.
    const before = active.get(claim.runId) ?? Promise.resolve();
    const work = before
      .then(() => executeRun(claim, claimedAt, engine))
      .catch((error) => {
        // The claim runs out, and the run goes on from its last save.
        console.error(`Run ${claim.runId} was let go`, error);
      })
      .finally(() => {
        if (active.get(claim.runId) === work) active.delete(claim.runId);
        wake();
      });
    active.set(claim.runId, work);
  };

  const loop = async () => {
    const listener = await runs.onWork(wake);
    let lastProblem = "";
    while (!stopping.signal.aborted) {
      alarm = new AbortController();
      const room = settings.runsAtOncePerWorker - active.size;
      let claimed: ClaimedRun[] = [];
      if (room > 0) {
        const claimedAt = Date.now();
        try {
          claimed = await runs.claimRuns({
            workerId,
            atMost: room,
            runsAtOncePerWorkspace: settings.runsAtOncePerWorkspace,
            runsAtOncePerWorkflow: settings.runsAtOncePerWorkflow,
            claimForMs: settings.claimForMs,
          });
          lastProblem = "";
        } catch (error) {
          // Tried again every second, so the same problem is reported once.
          if (String(error) !== lastProblem) {
            console.error("Could not look for runs", error);
          }
          lastProblem = String(error);
        }
        for (const claim of claimed) start(claim, claimedAt);
      }
      // Fewer than there was room for means that nothing more is due.
      if (claimed.length < room || room <= 0) {
        await sleep(settings.lookEveryMs, alarm.signal);
      }
    }
    await Promise.all(active.values());
    await listener.close();
  };

  return {
    finished: loop(),
    stop: () => {
      stopping.abort();
      wake();
    },
  };
}
