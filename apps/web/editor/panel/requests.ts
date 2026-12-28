import type { AskedTable, FoundTable, JsonObject } from "@z8x/core/contracts";
import type { Tried } from "@z8x/core/node-format";
import type { FormProblem } from "./form";
import type { GivenByStep } from "./picker/given-fields";

/** What a route answers: what was asked for, or a message for the person. */
export type Answer<Asked> = Asked | { problem: string };

export interface Webhook {
  address: string;
  /** Such as a script to paste. */
  text: string | null;
}

export interface PublishedTrigger {
  webhook: Webhook | null;
  /** How many looks at what it watches failed in a row, and why. */
  failures: number;
  error: string | null;
}

export interface NextTimes {
  timeZone: string;
  times: string[];
}

export const checkStep = (step: {
  type: string;
  version: number;
  settings: JsonObject;
}) =>
  ask<{ problems: FormProblem[] }>("/api/settings-check", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(step),
  });

/** What an item of a list makes of an example. */
export const tryItem = (asked: {
  type: string;
  version: number;
  setting: string;
  item: JsonObject;
  example: string;
}) =>
  ask<{ tried: Tried | null }>("/api/try-it", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(asked),
  });

export const readNextTimes = (cron: string, timeZone: string) =>
  ask<NextTimes>(`/api/next-times?${new URLSearchParams({ cron, timeZone })}`);

export function readGivenFields(workflowId: string, stepIds: string[]) {
  const steps = new URLSearchParams(stepIds.map((id) => ["step", id]));
  return ask<{ given: Record<string, GivenByStep> }>(
    `/api/workflows/${encodeURIComponent(workflowId)}/samples?${steps}`,
  );
}

export type WantedTable = Omit<AskedTable, "id" | "workspaceId">;

/** What a table in somebody's app is like now. The worker reads it. */
export const readTable = (wanted: WantedTable) =>
  ask<FoundTable>("/api/tables", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(wanted),
  });

const triggerPath = (workflowId: string, stepId: string) =>
  `/api/workflows/${encodeURIComponent(workflowId)}/triggers/${encodeURIComponent(stepId)}`;

export const readTrigger = (workflowId: string, stepId: string) =>
  ask<{ trigger: PublishedTrigger | null }>(triggerPath(workflowId, stepId));

export const makeNewAddress = (workflowId: string, stepId: string) =>
  ask<{ webhook: Webhook }>(triggerPath(workflowId, stepId), {
    method: "POST",
  });

export async function ask<Asked extends object>(
  path: string,
  options: RequestInit = {},
): Promise<Answer<Asked>> {
  try {
    // A route sends someone who is signed out to the login page. Following it
    // would lose what they have filled in.
    const response = await fetch(path, { ...options, redirect: "manual" });
    if (response.type === "opaqueredirect") {
      return {
        problem:
          "You are signed out. Sign in again in another tab, then come back here.",
      };
    }
    return await response.json();
  } catch {
    return {
      problem: "That did not work. Check your connection and try again.",
    };
  }
}
