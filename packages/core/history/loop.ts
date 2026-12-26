import type { DueRun } from "../contracts/history-store";
import type { Loop, LoopContext } from "../contracts/loop";
import type { PublishedWorkflow } from "../contracts/workflow";
import { repeat } from "../triggers/repeat";
import { withKeptValues } from "./kept";
import { draftLines } from "./lines";

const SECOND = 1_000;
const EVERY = { write: 2 * SECOND, removeOld: 3_600 * SECOND };
const NUMBERED_AT_ONCE = 1_000;
const READ_AT_ONCE = 100;
const VERSIONS_KEPT = 100;

/**
 * Writes what the dashboards show: a line for each run, and one for everything
 * that its steps did. It reads only saved rows, so it can fall behind or crash
 * without changing any run, and then goes on where it was. Several workers may do
 * this at once.
 */
export function startHistoryLoop({
  adapters,
  nodes,
  every = EVERY,
}: Pick<LoopContext, "nodes"> & {
  adapters: Pick<LoopContext["adapters"], "history" | "files">;
  every?: typeof EVERY;
}): Loop {
  const { history } = adapters;
  let isStopping = false;
  const writer = { ...adapters, nodes, versions: new Map() };
  const jobs = [
    repeat(every.write, "write the history of runs", () =>
      writeHistory(writer, () => isStopping),
    ),
    repeat(every.removeOld, "remove old history", () => history.removeOld()),
  ];
  return {
    finished: Promise.all(jobs.map((job) => job.finished)).then(() => {}),
    stop() {
      isStopping = true;
      for (const job of jobs) job.stop();
    },
  };
}

interface Writer
  extends Pick<LoopContext["adapters"], "history" | "files">,
    Pick<LoopContext, "nodes"> {
  /** Published versions never change, so they are kept in memory. */
  versions: Map<string, PublishedWorkflow>;
}

/**
 * Writes everything that is due. A run that cannot be read holds up no other. It
 * stays due, and is not deleted before its history is written.
 */
async function writeHistory(
  writer: Writer,
  isStopping: () => boolean,
): Promise<void> {
  const { history } = writer;
  while (!isStopping()) {
    if ((await history.numberRuns(NUMBERED_AT_ONCE)) < NUMBERED_AT_ONCE) break;
  }
  const errors: unknown[] = [];
  const except: string[] = [];
  while (!isStopping()) {
    const due = await history.dueRuns({ atMost: READ_AT_ONCE, except });
    if (due.length === 0) break;
    for (const run of due) {
      if (isStopping()) return;
      const isWritten = await writeRun(run, writer).catch((error) => {
        errors.push(error);
        return false;
      });
      // Also one that changes while it is read, or this might never end.
      if (!isWritten) except.push(run.runId);
    }
  }
  if (errors.length > 0) throw errors[0];
}

/** False if the run was changed meanwhile. The next round looks at it again. */
async function writeRun(due: DueRun, writer: Writer): Promise<boolean> {
  const { history, versions, files, nodes } = writer;
  const known = versions.get(due.workflowVersionId);
  const run = await history.readRun(due, { withWorkflow: !known });
  if (!run) return false;
  const workflow = run.workflow ?? known;
  if (!workflow) throw new Error("The workflow version was not loaded");
  versions.set(due.workflowVersionId, workflow);
  const [oldest] = versions.keys();
  if (versions.size > VERSIONS_KEPT && oldest) versions.delete(oldest);

  const drafts = draftLines(run, workflow);
  const source = { due, run, workflow, nodes, history, files };
  const written = await withKeptValues(drafts, source);
  return history.writeRun(due, run.seen, written);
}
