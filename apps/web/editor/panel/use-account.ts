import type { NodeDescription } from "@z8x/core/node-format";
import { useEffect, useState } from "react";
import { readLoginChoice } from "../../credentials/requests";
import type { LoginChoice, SavedChoice } from "../../credentials/shown-logins";
import type { Answer } from "./requests";

type Need = NonNullable<NodeDescription["connection"]>;

export interface AccountState {
  need: Need;
  /** Null while it is being read. */
  answer: Answer<LoginChoice> | null;
  /** The login that the step uses. It may be chosen and no longer exist. */
  connectionId: string | null;
  chosen: SavedChoice | null;
  /** The settings make no sense before there is an account. */
  hidesSettings: boolean;
  choose: (connectionId: string | null) => void;
  /** After a new login was saved in the panel itself. */
  added: (connectionId: string) => void;
  /** After the app has refused something, which may have been the login. */
  readAgain: () => void;
}

/**
 * The login of a step. A node that needs one, in a workspace that has exactly
 * one, uses it without a question.
 */
export function useAccount(
  need: Need | null,
  connectionId: string | null,
  choose: (connectionId: string | null) => void,
): AccountState | null {
  const [answer, setAnswer] = useState<AccountState["answer"]>(null);
  /** Goes up to read the list again. */
  const [reading, setReading] = useState(0);
  const app = need?.app;

  // biome-ignore lint/correctness/useExhaustiveDependencies: `reading` starts it again
  useEffect(() => {
    if (app === undefined) return;
    let isOpen = true;
    readLoginChoice(app).then((next) => {
      if (!isOpen) return;
      // The last list is still good when another look at it fails, such as without
      // a connection. Without it, the settings would leave the screen.
      setAnswer((last) =>
        last && "saved" in last && "problem" in next ? last : next,
      );
    });
    return () => {
      isOpen = false;
    };
  }, [app, reading]);

  if (!need) return null;
  const readAgain = () => setReading((count) => count + 1);
  const saved = answer && "saved" in answer ? answer.saved : [];
  const only = !need.optional && saved.length === 1 ? saved[0]?.id : undefined;
  const usedId = connectionId ?? only ?? null;
  const chosen = saved.find(({ id }) => id === usedId) ?? null;
  const isRead = answer !== null && "saved" in answer;
  return {
    need,
    answer,
    connectionId: usedId,
    chosen,
    // While the list is not there, a login that was chosen is taken as good.
    hidesSettings: !need.optional && !(isRead ? chosen : usedId),
    choose,
    added(id) {
      choose(id);
      // The last list does not have it.
      setAnswer(null);
      readAgain();
    },
    readAgain,
  };
}

/** What the node needs and the person has not allowed. */
export const missingScopes = (need: Need, { scopes }: SavedChoice): string[] =>
  (need.scopes ?? []).filter((scope) => !scopes.includes(scope));
