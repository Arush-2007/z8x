import {
  type RunGlance,
  type RunPlace,
  type RunProgress,
  readRunProgress,
  type StepProgress,
} from "@z8x/adapters/postgres";
import type { PublishedWorkflow, WorkflowStep } from "@z8x/core/contracts";
import { nodes } from "@z8x/nodes";
import { formatDistanceToNow } from "date-fns";
import { database } from "../database";
import { formatDuration } from "./format-duration";
import { type StepState, stepStates } from "./step-states";
import { HELD_BECAUSE, isOver, STATUS_NAMES } from "./words";

/** One run as the browser shows it. All of it is text, so it needs no code there. */
export interface RunView {
  id: string;
  workflow: { id: string; name: string };
  status: RunProgress["status"];
  statusName: string;
  isOver: boolean;
  isTest: boolean;
  /** Whether Stop was pressed and the last step still goes on. */
  isStopping: boolean;
  /** Why the run does not go on by itself right now. */
  note: string | null;
  /** It paused because a sign-in expired, and nothing else is open. */
  needsSignIn: boolean;
  canRunAgain: boolean;
  /** Such as “5 minutes ago”. */
  started: string | null;
  finished: string | null;
  duration: string | null;
  /** For the canvas: the state of every step that this run can reach. */
  states: Record<string, StepState>;
  /** The steps that ran, or that run now, in order. */
  steps: StepLine[];
  /** The ones that this run did not reach. */
  skipped: { id: string; name: string }[];
}

export interface StepLine {
  id: string;
  name: string;
  /** What kind of step it is, if its name does not say the same. */
  nodeName: string | null;
  state: StepState;
  /** It went on, but some of its items failed. */
  hasFailedItems: boolean;
  error: string | null;
  duration: string | null;
  /** How many of its items a person has to say something about. */
  unsure: number;
  /** Changes when the step has new data to show. */
  version: string;
}

/** Published versions never change, so the last ones are kept in memory. */
const versions = new Map<string, PublishedWorkflow>();
const VERSIONS_KEPT = 50;

/** Null if the workspace has no such run. */
export async function readRunView(
  place: RunPlace,
  knownVersionId?: string,
): Promise<{
  view: RunView;
  document: PublishedWorkflow;
  versionId: string;
  glance: RunGlance;
} | null> {
  const known =
    knownVersionId !== undefined && versions.has(knownVersionId)
      ? knownVersionId
      : null;
  const run = await readRunProgress(database(), place, {
    knownVersionId: known,
  });
  if (!run) return null;
  const { versionId } = run;
  const document = run.document ?? versions.get(versionId);
  // It was forgotten while the database answered.
  if (!document) return readRunView(place);
  versions.delete(versionId);
  versions.set(versionId, document);
  const [oldest] = versions.keys();
  if (versions.size > VERSIONS_KEPT && oldest) versions.delete(oldest);
  return { view: viewOf(run, document), document, versionId, glance: run };
}

export function viewOf(run: RunProgress, document: PublishedWorkflow): RunView {
  const { status, startedAt, finishedAt } = run;
  const states = stepStates(document, run);
  const byId = new Map(document.steps.map((step) => [step.id, step]));
  const progress = new Map(run.steps.map((step) => [step.stepId, step]));
  const isRunOver = isOver(status);
  const reached: StepLine[] = [];
  const skipped: RunView["skipped"] = [];
  for (const [id, state] of states) {
    const step = byId.get(id);
    if (!step) continue;
    if (state === "skipped" || (state === "initial" && isRunOver)) {
      skipped.push({ id, name: step.name });
    } else if (state !== "initial") {
      reached.push(lineOf(step, state, progress.get(id), document));
    }
  }

  const unsure = run.steps.reduce((all, step) => all + step.unsure, 0);
  const isSignIn = run.steps.some(
    ({ status, error }) =>
      status !== "succeeded" && error?.kind === "sign-in-expired",
  );
  const needsSignIn = status === "paused" && unsure === 0 && isSignIn;
  return {
    id: run.id,
    workflow: { id: run.workflowId, name: run.workflowName },
    status,
    statusName: STATUS_NAMES[status],
    isOver: isRunOver,
    isTest: run.isTest,
    isStopping: status === "running" && run.stopRequested,
    note: noteOf(run),
    needsSignIn,
    canRunAgain: !run.isPart,
    started: startedAt && ago(startedAt),
    finished: finishedAt && ago(finishedAt),
    duration:
      startedAt && finishedAt
        ? formatDuration(finishedAt.getTime() - startedAt.getTime())
        : null,
    states: Object.fromEntries(states),
    steps: reached,
    skipped,
  };
}

const ago = (date: Date) => formatDistanceToNow(date, { addSuffix: true });

function noteOf({ status, held, startedAt, wakeAt }: RunProgress) {
  if (held) return HELD_BECAUSE[held];
  if (status !== "queued" || !startedAt || wakeAt <= new Date()) return null;
  return `A step will be tried again ${ago(wakeAt)}.`;
}

function lineOf(
  step: WorkflowStep,
  state: StepState,
  progress: StepProgress | undefined,
  document: PublishedWorkflow,
): StepLine {
  const nodeName = nodes.find(step.type, step.version)?.name ?? step.type;
  const { startedAt = null, finishedAt = null, error } = progress ?? {};
  return {
    id: step.id,
    name: step.name,
    nodeName: nodeName === step.name ? null : nodeName,
    state,
    hasFailedItems: progress?.status === "succeeded" && Boolean(error),
    error: error ? withNames(error.message, document) : null,
    duration:
      startedAt && finishedAt
        ? formatDuration(finishedAt.getTime() - startedAt.getTime())
        : null,
    unsure: progress?.unsure ?? 0,
    version: [
      progress?.status,
      progress?.attempts,
      progress?.sent,
      progress?.unsure,
    ].join(" "),
  };
}

/** The engine names steps by their ids, and people know only their names. */
export const withNames = (message: string, { steps }: PublishedWorkflow) =>
  steps.reduce(
    (text, { id, name }) => text.replaceAll(`“${id}”`, `“${name}”`),
    message,
  );
