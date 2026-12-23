"use server";

import {
  deleteLogin,
  readLoginUses,
  renameLogin,
} from "@z8x/adapters/postgres";
import { refresh } from "next/cache";
import { requireWorkspace } from "../auth/workspace";
import { database } from "../database";
import type { Outcome } from "../workflows/actions";
import { LONGEST_NAME } from "../workflows/names";

const NOT_FOUND = {
  problem: "This credential was not found. Someone may have deleted it.",
};

export async function renameCredentialAction(
  connectionId: string,
  typed: string,
): Promise<Outcome<object>> {
  const { workspace } = await requireWorkspace();
  const name = String(typed).trim();
  if (!name) return { problem: "Name is required" };
  if (name.length > LONGEST_NAME) {
    return { problem: `A name has at most ${LONGEST_NAME} characters` };
  }
  const isRenamed = await renameLogin(database(), {
    workspaceId: workspace.id,
    connectionId: String(connectionId),
    name,
  });
  refresh();
  return isRenamed ? {} : NOT_FOUND;
}

/** The workflows that would stop working without it. */
export async function readCredentialUsesAction(
  connectionId: string,
): Promise<{ uses: { name: string; isLive: boolean }[] }> {
  const { workspace } = await requireWorkspace();
  const uses = await readLoginUses(database(), {
    workspaceId: workspace.id,
    connectionId: String(connectionId),
  });
  return { uses: uses.map(({ name, isLive }) => ({ name, isLive })) };
}

export async function deleteCredentialAction(
  connectionId: string,
): Promise<Outcome<object>> {
  const { workspace } = await requireWorkspace();
  const result = await deleteLogin(database(), {
    workspaceId: workspace.id,
    connectionId: String(connectionId),
  });
  if (result === "watched") {
    return {
      problem:
        "A published workflow starts when something changes there, so it cannot be deleted yet. Choose another login in that workflow and publish it, or delete the workflow.",
    };
  }
  refresh();
  return result ? {} : NOT_FOUND;
}
