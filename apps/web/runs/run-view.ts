import {
  approvalLink,
  type RunGlance,
  type RunPlace,
  type RunProgress,
  readRunProgress,
  type StepProgress,
  withNames,
} from "@z8x/adapters/postgres";
import type { PublishedWorkflow, WorkflowStep } from "@z8x/core/contracts";
import { nodes } from "@z8x/nodes";
import { formatDistanceToNow } from "date-fns";
import { database } from "../database";
import type { StepState } from "../editor/step-states";
import { formatDuration } from "./format-duration";
import { runName } from "./run-name";
import { stepStates } from "./step-states";
import { eventNote, isOver, STATUS_NAMES, whyHeld } from "./words";

/** One run as the browser shows it. All of it is text, so it needs no code there. */
export interface RunView {
  id: string;
  /** Its full name, such as “New jobs_2004”. */
  name: string;
  workflow: { id: string; name: string };
  status: RunProgress["status"];
  statusName: string;
  isOver: boolean;
  /** Neither this run nor any that a split made of it still goes on. */
  isAllOver: boolean;
  /** And its name is settled too, so nothing here changes by itself any more. */
  isFinal: boolean;
  isTest: boolean;
  /** Whether Stop was pressed and the last step still goes on. */
  isStopping: boolean;
  /** Why the run does not go on by itself right now. */
  note: string | null;
  /** It paused because a sign-in expired, and nothing else is open. */
  needsSignIn: boolean;
  canRunAgain: boolean;
  /** The page where a person answers what the run waits for. */
  question: string | null;
  /** The run that was split, and which item this one goes on with, from 1. */
  part: { of: string; number: number } | null;
  /** The runs that a split has made of this one. Null when there are none. */
  parts: RunProgress["parts"] | null;
  /** An event that waits for a person. Null for everything that is a run. */
  event: { canRun: boolean } | null;
  /** Such as “Started with version 3, went on with version 4”. */
  versions: string | null;
  /** When a kept event arrived, such as “5 minutes ago”. */
  arrived: string | null;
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
  /** The run was stopped before this step was done. */
  wasCutOff: boolean;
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
  const { versionId, parts } = run;
  const document = run.document ?? versions.get(versionId);
  // It was forgotten while the database answered.
  if (!document) return readRunView(place);
  versions.delete(versionId);
  versions.set(versionId, document);
  const [oldest] = versions.keys();
  if (versions.size > VERSIONS_KEPT && oldest) versions.delete(oldest);
  return {
    view: viewOf(run, document),
    document,
    versionId,
    glance: { ...run, openParts: parts.open },
  };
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
  const { parentRunId, splitItem, openApprovalId, parts } = run;
  const isAllOver = isRunOver && parts.open === 0;
  const needsSignIn = status === "paused" && unsure === 0 && isSignIn;
  return {
    id: run.id,
    name: runName(run),
    workflow: { id: run.workflowId, name: run.workflowName },
    status,
    statusName: STATUS_NAMES[status],
    isOver: isRunOver,
    isAllOver,
    isFinal: isAllOver && !run.isNameComing,
    isTest: run.isTest,
    isStopping: status === "running" && run.stopRequested,
    note: noteOf(run),
    needsSignIn,
    canRunAgain: parentRunId === null && status !== "kept" && !run.isClosed,
    question: openApprovalId && approvalLink(openApprovalId),
    part: parentRunId
      ? { of: parentRunId, number: (splitItem ?? 0) + 1 }
      : null,
    parts: parts.all > 0 ? parts : null,
    event: status === "kept" ? { canRun: !run.held && !run.isLost } : null,
    versions:
      run.firstVersion === null
        ? null
        : `Started with version ${run.firstVersion}, went on with version ${run.version}`,
    arrived: status === "kept" ? ago(run.createdAt) : null,
    started: startedAt && ago(startedAt),
    finished: finishedAt && ago(finishedAt),
    duration:
      startedAt && finishedAt
        ? formatDuration(finishedAt.getTime() - startedAt.getTime())
        : null,
    states: {
      ...Object.fromEntries(run.doneBefore.map((id) => [id, "success"])),
      ...Object.fromEntries(states),
    },
    steps: reached,
    skipped,
  };
}

const ago = (date: Date) => formatDistanceToNow(date, { addSuffix: true });

function noteOf(run: RunProgress) {
  const { status, startedAt, wakeAt, openApprovalId } = run;
  const note = eventNote(run) ?? whyHeld(run);
  if (note) return note;
  if (status === "waiting" && !openApprovalId) {
    return wakeAt > new Date()
      ? `This run waits, and goes on ${ago(wakeAt)}.`
      : "This run has waited, and goes on in a moment.";
  }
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
    wasCutOff:
      state === "error" &&
      progress?.status !== "succeeded" &&
      progress?.status !== "failed",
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
