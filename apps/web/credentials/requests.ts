import { type Answer, ask } from "../editor/panel/requests";
import type { SavedKey } from "./save-key";
import type { LoginChoice } from "./shown-logins";

export const readLoginChoice = (app: string): Promise<Answer<LoginChoice>> =>
  ask(`/api/connections?${new URLSearchParams({ app })}`);

export const sendKey = (key: {
  app: string;
  way: string;
  typed: Record<string, string>;
  name?: string;
  connectionId?: string;
}): Promise<SavedKey> =>
  ask("/api/connections", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(key),
  });

/** Leaves this page for the app's own login page. */
export const loginAddress = (
  app: string,
  step?: { workflow: string; step: string; type: string; version: number },
): string =>
  `/connections/start?${new URLSearchParams({
    app,
    ...(step && { ...step, version: String(step.version) }),
  })}`;
