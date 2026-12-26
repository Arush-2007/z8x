import {
  countRuns,
  countSteps,
  readDashboardWorkflow,
  type WorkflowScope,
} from "@z8x/adapters/postgres";
import { database } from "../database";
import { inFull } from "./numbers";
import { firstDay, todayIn } from "./period";
import { knownSteps, StepTable, whatToCount } from "./step-table";
import { resultsOf } from "./view";

const RESULTS = 2;

/** The runs of a workflow and what they did, for as long as the history goes back. */
export async function readTotals(
  scope: WorkflowScope,
): Promise<{ number: string; words: string }[]> {
  const found = await readDashboardWorkflow(database(), scope);
  if (!found) return [];
  const { timeZone } = found;
  const today = todayIn(timeZone);
  const days = { ...scope, timeZone, from: firstDay(today), to: today };
  const live = knownSteps(found.steps.steps);
  const [months, counted] = await Promise.all([
    countRuns(database(), days, "month"),
    countSteps(database(), days, whatToCount(live)),
  ]);
  const runs = months.reduce(
    (sum, { worked, failed, open }) => sum + worked + failed + open,
    0,
  );
  const table = new StepTable(live, counted, runs > 0);
  return [
    { number: inFull(runs), words: runs === 1 ? "run" : "runs" },
    ...resultsOf(live, table, counted.different).slice(0, RESULTS),
  ];
}
