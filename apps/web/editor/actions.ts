"use server";

import {
  publishDraft,
  renameWorkflow,
  setPaused,
  startTestRun,
} from "@z8x/adapters/postgres";
import type { DraftProblem } from "@z8x/core/references";
import { nodes } from "@z8x/nodes";
import { revalidatePath } from "next/cache";
import { requireWorkspace } from "../auth/workspace";
import { database } from "../database";
import type { Outcome } from "../workflows/actions";
import { LONGEST_NAME } from "../workflows/names";
import { isRevision } from "./lib/revision";
import { TEST_RUN_TEXTS } from "./test-run-texts";

/** The draft that the editor showed is not the newest one, or not ready. */
export type NotReady =
  | { result: "outdated"; revision: number }
  | { result: "refused"; problems: DraftProblem[] };

const NOT_FOUND = {
  problem: "This workflow was not found. Someone may have deleted it.",
};

/** Finds a workflow only in the person's own workspace. */
async function scopeOf(workflowId: string) {
  const { workspace } = await requireWorkspace();
  return { workspaceId: workspace.id, workflowId: String(workflowId) };
}

export async function publishAction(
  workflowId: string,
  revision: number,
): Promise<Outcome<{ result: "published" } | NotReady>> {
  const scope = await scopeOf(workflowId);
  if (!isRevision(revision)) return NOT_FOUND;
  const answer = await publishDraft(database(), scope, { revision, nodes });
  if (answer?.result !== "published") return answer ?? NOT_FOUND;
  // The list of workflows says which ones are published.
  revalidatePath("/workflows");
  return { result: "published" };
}

export async function testRunAction(
  workflowId: string,
  revision: number,
): Promise<Outcome<{ result: "started"; runId: string } | NotReady>> {
  const scope = await scopeOf(workflowId);
  if (!isRevision(revision)) return NOT_FOUND;
  const answer = await startTestRun(database(), scope, { revision, nodes });
  if (!answer) return NOT_FOUND;
  switch (answer.result) {
    case "started":
    case "outdated":
    case "refused":
      return answer;
    default:
      return { problem: TEST_RUN_TEXTS[answer.result] };
  }
}

export async function pauseAction(
  workflowId: string,
  paused: boolean,
): Promise<Outcome<{ pausedAt: Date | null; pauseReason: string | null }>> {
  const scope = await scopeOf(workflowId);
  return (await setPaused(database(), scope, paused === true)) ?? NOT_FOUND;
}

export async function renameAction(
  workflowId: string,
  typed: string,
): Promise<Outcome<{ name: string }>> {
  const scope = await scopeOf(workflowId);
  const name = String(typed).trim();
  if (!name) return { problem: "Give the workflow a name." };
  if (name.length > LONGEST_NAME) {
    return { problem: `A name has at most ${LONGEST_NAME} characters.` };
  }
  const isRenamed = await renameWorkflow(database(), { ...scope, name });
  if (!isRenamed) return NOT_FOUND;
  revalidatePath("/workflows");
  return { name };
}
