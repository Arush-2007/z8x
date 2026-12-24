"use server";

import {
  answerUnsure,
  runAgain,
  stopRun,
  tryAgain,
  type UnsureAnswer,
} from "@z8x/adapters/postgres";
import { limits } from "@z8x/core/limits";
import { nodes } from "@z8x/nodes";
import { refresh } from "next/cache";
import { requireWorkspace } from "../auth/workspace";
import { database } from "../database";
import { TEST_RUN_TEXTS } from "../editor/test-run-texts";
import type { Outcome } from "../workflows/actions";

const NOT_FOUND = {
  problem: "This run was not found. Its workflow may have been deleted.",
};
const TOO_LATE = {
  problem: "Too late: this run has already gone on, or it was stopped.",
};

export async function runAgainAction(
  runId: string,
): Promise<Outcome<{ runId: string }>> {
  const { workspace } = await requireWorkspace();
  const answer = await runAgain(database(), {
    workspaceId: workspace.id,
    runId: String(runId),
    nodes,
  });
  refresh();
  switch (answer?.result) {
    case undefined:
      return NOT_FOUND;
    case "started":
      return { runId: answer.runId };
    case "limit-reached":
      return {
        problem:
          "This month's runs are used up. New runs can start next month.",
      };
    // These are only for a run that tested a draft.
    case "test-limit-reached":
    case "plan-ended":
    case "not-in-plan":
      return { problem: TEST_RUN_TEXTS[answer.result] };
    case "kept":
      return {
        problem: "This event has not run yet. Run it or discard it.",
      };
    case "part-of-a-split":
      return {
        problem:
          "This run is part of a larger one, so it cannot run again alone. Re-run the first one instead.",
      };
    case "too-old":
      return {
        problem: `This run ended more than ${limits.daysRunsAreKept} days ago. It will be deleted soon, so it cannot run again.`,
      };
  }
}

export async function stopRunAction(
  runId: string,
): Promise<Outcome<{ isStopped: boolean }>> {
  const { workspace } = await requireWorkspace();
  const answer = await stopRun(database(), {
    workspaceId: workspace.id,
    runId: String(runId),
  });
  refresh();
  if (answer === null) return NOT_FOUND;
  if (answer === "over") return { problem: "This run had already ended." };
  return { isStopped: answer === "stopped" };
}

const ANSWERS: readonly unknown[] = [
  "arrived",
  "send-again",
  "go-on-without",
] satisfies UnsureAnswer[];

/** What a person says about something that was sent, perhaps. */
export async function answerUnsureAction(
  runId: string,
  stepId: string,
  itemIndex: number,
  answer: UnsureAnswer,
): Promise<Outcome<{ goesOn: boolean }>> {
  const { workspace } = await requireWorkspace();
  if (!Number.isInteger(itemIndex) || !ANSWERS.includes(answer)) {
    return NOT_FOUND;
  }
  const result = await answerUnsure(database(), {
    workspaceId: workspace.id,
    runId: String(runId),
    stepId: String(stepId),
    itemIndex,
    answer,
  });
  refresh();
  if (result === null) return NOT_FOUND;
  return result === "too-late" ? TOO_LATE : { goesOn: result === "goes-on" };
}

export async function tryAgainAction(runId: string): Promise<Outcome<object>> {
  const { workspace } = await requireWorkspace();
  const result = await tryAgain(database(), {
    workspaceId: workspace.id,
    runId: String(runId),
  });
  refresh();
  if (result === null) return NOT_FOUND;
  return result === "too-late" ? TOO_LATE : {};
}
