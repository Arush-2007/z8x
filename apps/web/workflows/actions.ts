"use server";

import {
  closeWorkflow,
  copyWorkflow,
  createWorkflow,
  deleteWorkflow,
} from "@z8x/adapters/postgres";
import { refresh } from "next/cache";
import { requireWorkspace } from "../auth/workspace";
import { database } from "../database";
import { LONGEST_NAME } from "./names";

/** What a change gives back: what it made, or a message for the person. */
export type Outcome<Made> = Made | { problem: string };

const NOT_FOUND = {
  problem:
    "This workflow was not found. Someone may have deleted or closed it.",
};

export async function createWorkflowAction(
  typed: string,
): Promise<Outcome<{ id: string }>> {
  const { workspace } = await requireWorkspace();
  const name = String(typed).trim();
  if (!name) return { problem: "Give the workflow a name." };
  if (name.length > LONGEST_NAME) {
    return { problem: `A name has at most ${LONGEST_NAME} characters.` };
  }
  const created = await createWorkflow(database(), {
    workspaceId: workspace.id,
    name,
  });
  refresh();
  return created;
}

export async function copyWorkflowAction(
  workflowId: string,
): Promise<Outcome<{ name: string }>> {
  const { workspace } = await requireWorkspace();
  const copy = await copyWorkflow(database(), {
    workspaceId: workspace.id,
    workflowId: String(workflowId),
  });
  refresh();
  return copy ? { name: copy.name } : NOT_FOUND;
}

/** Closes it for good. Its dashboard stays. */
export async function closeWorkflowAction(
  workflowId: string,
): Promise<Outcome<object>> {
  const { workspace } = await requireWorkspace();
  const isClosed = await closeWorkflow(database(), {
    workspaceId: workspace.id,
    workflowId: String(workflowId),
  });
  refresh();
  return isClosed ? {} : NOT_FOUND;
}

export async function deleteWorkflowAction(
  workflowId: string,
): Promise<Outcome<object>> {
  const { workspace } = await requireWorkspace();
  const isDeleted = await deleteWorkflow(database(), {
    workspaceId: workspace.id,
    workflowId: String(workflowId),
  });
  refresh();
  return isDeleted ? {} : NOT_FOUND;
}
