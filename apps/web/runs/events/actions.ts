"use server";

import {
  discardKeptEvents,
  type KeptEvents,
  listKeptEvents,
  type StartKeptAnswer,
  startKeptEvents,
} from "@z8x/adapters/postgres";
import { refresh } from "next/cache";
import { requireWorkspace } from "../../auth/workspace";
import { database } from "../../database";
import type { Outcome } from "../../workflows/actions";
import { events } from "./texts";

const NOT_FOUND = {
  problem: "This workflow was not found. Someone may have deleted it.",
};

/** What was done, in words, and the events of the workflow that are left. */
type Done = Outcome<{ message: string; left: KeptEvents | null }>;

/** All kept events of a workflow, or the one with this id. */
async function chosen(workflowId: string, runId: string | null) {
  const { workspace } = await requireWorkspace();
  const scope = { workspaceId: workspace.id, workflowId: String(workflowId) };
  return {
    scope,
    events: { ...scope, ...(runId === null ? {} : { runId: String(runId) }) },
  };
}

async function done(
  scope: { workspaceId: string; workflowId: string },
  message: string,
): Promise<Done> {
  const [left = null] = await listKeptEvents(database(), scope);
  refresh();
  return { message, left };
}

export async function runEventsAction(
  workflowId: string,
  runId: string | null,
): Promise<Done> {
  const { scope, events } = await chosen(workflowId, runId);
  const answer = await startKeptEvents(database(), events);
  return answer ? done(scope, startedText(answer)) : NOT_FOUND;
}

export async function discardEventsAction(
  workflowId: string,
  runId: string | null,
): Promise<Done> {
  const { scope, events: discarded } = await chosen(workflowId, runId);
  const count = await discardKeptEvents(database(), discarded);
  return done(scope, count > 0 ? `${events(count)} discarded.` : TOO_LATE);
}

const TOO_LATE = "Somebody has already run or discarded this.";

function startedText(answer: StartKeptAnswer): string {
  if (answer.result === "too-late") return TOO_LATE;
  if (answer.result === "stopped") {
    return "This workflow is stopped, so its events cannot run now.";
  }
  const { started, left, lost } = answer;
  return [
    ...(started > 0 ? [`${events(started)} started.`] : []),
    ...(left > 0
      ? [
          `This month's runs are used up, so ${events(left)} ${left === 1 ? "waits" : "wait"} until next month.`,
        ]
      : []),
    ...(lost > 0 ? [`${events(lost)} can only be discarded.`] : []),
  ].join(" ");
}
