"use server";

import {
  endOtherSessions,
  endSession,
  saveFailureEmails,
  saveWorkspaceSettings,
} from "@z8x/adapters/postgres";
import { isTimeZone } from "@z8x/core/triggers";
import { nodes } from "@z8x/nodes";
import { refresh } from "next/cache";
import { requireWorkspace } from "../auth/workspace";
import { database } from "../database";
import type { Outcome } from "../workflows/actions";
import { LONGEST_NAME } from "./names";

export async function saveWorkspaceAction(
  typedName: string,
  timeZone: string,
): Promise<Outcome<object>> {
  const { workspace } = await requireWorkspace();
  const name = String(typedName).trim();
  if (!name) return { problem: "Give the workspace a name." };
  if (name.length > LONGEST_NAME) {
    return { problem: `A name has at most ${LONGEST_NAME} characters.` };
  }
  if (!isTimeZone(String(timeZone))) {
    return { problem: "Choose a time zone from the list." };
  }
  await saveWorkspaceSettings(database(), {
    workspaceId: workspace.id,
    name,
    timeZone: String(timeZone),
    nodes,
  });
  refresh();
  return {};
}

export async function saveFailureEmailsAction(
  isOn: boolean,
): Promise<Outcome<object>> {
  const { user, workspace } = await requireWorkspace();
  const member = { workspaceId: workspace.id, userId: user.id };
  await saveFailureEmails(database(), member, isOn === true);
  refresh();
  return {};
}

export async function endSessionAction(
  sessionId: string,
): Promise<Outcome<object>> {
  const { user } = await requireWorkspace();
  await endSession(database(), {
    userId: user.id,
    sessionId: String(sessionId),
  });
  refresh();
  return {};
}

export async function endOtherSessionsAction(): Promise<Outcome<object>> {
  const { user, sessionId } = await requireWorkspace();
  await endOtherSessions(database(), { userId: user.id, keepId: sessionId });
  refresh();
  return {};
}
