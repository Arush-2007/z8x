"use server";

import {
  cancelRuns,
  type KeptEvents,
  listKeptEvents,
  type PauseState,
  pauseWorkflow,
  planResume,
  type ResumeChoice,
  type ResumePlan,
  resumeWorkflow,
  type WorkflowScope,
} from "@z8x/adapters/postgres";
import { requireWorkspace } from "../../auth/workspace";
import { database } from "../../database";
import type { Outcome } from "../../workflows/actions";

const NOT_FOUND = {
  problem:
    "This workflow was not found. Someone may have deleted or closed it.",
};
const RESUMED: PauseState = { pausedAt: null, pauseReason: null };

/** What the editor shows about a workflow after a change. */
interface Changed {
  pause: PauseState;
  events: KeptEvents | null;
}

/** Runs that ended at once, and runs that end after the step they are doing. */
export interface Cancelled {
  stopped: number;
  stopping: number;
}

async function scopeOf(workflowId: string): Promise<WorkflowScope> {
  const { workspace } = await requireWorkspace();
  return { workspaceId: workspace.id, workflowId: String(workflowId) };
}

const eventsOf = async (scope: WorkflowScope) =>
  (await listKeptEvents(database(), scope))[0] ?? null;

export async function pauseAction(
  workflowId: string,
  waiting: "hold" | "cancel",
): Promise<Outcome<Changed & { cancelled: Cancelled | null }>> {
  const scope = await scopeOf(workflowId);
  const pause = await pauseWorkflow(database(), scope);
  if (!pause) return NOT_FOUND;
  // Only now, so that no run starts in between.
  const cancelled =
    waiting === "cancel" ? await cancelRuns(database(), scope) : null;
  return { pause, cancelled, events: await eventsOf(scope) };
}

export async function cancelRunsAction(
  workflowId: string,
): Promise<Outcome<Cancelled>> {
  return cancelRuns(database(), await scopeOf(workflowId));
}

/** What resuming would do. It is null if the workflow is not paused any more. */
export async function planResumeAction(
  workflowId: string,
): Promise<{ plan: ResumePlan | null }> {
  return { plan: await planResume(database(), await scopeOf(workflowId)) };
}

export async function resumeAction(
  workflowId: string,
  { seen, able, unable, busy }: ResumeChoice,
): Promise<
  Outcome<
    | (Changed & { result: "resumed"; continued: number; cancelled: number })
    | (Changed & { result: "not-paused" })
    | { result: "changed"; plan: ResumePlan }
  >
> {
  const scope = await scopeOf(workflowId);
  const answer = await resumeWorkflow(database(), scope, {
    seen: String(seen),
    able: able === "continue" ? "continue" : "cancel",
    unable: unable === "finish" ? "finish" : "cancel",
    busy: busy === "keep" ? "keep" : "wait",
  });
  if (!answer) return NOT_FOUND;
  if (answer.result === "changed") return answer;
  return { ...answer, pause: RESUMED, events: await eventsOf(scope) };
}
