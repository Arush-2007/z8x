import { replaceSecret, saveLogin } from "@z8x/adapters/postgres";
import {
  type Account,
  askWith,
  readAccount,
  readKey,
} from "@z8x/core/connections";
import { PermanentError } from "@z8x/core/node-format";
import { LONGEST_NAME } from "../workflows/names";
import { sealSecrets } from "./seal";
import { shownLogins } from "./shown-logins";
import type { LoginTools } from "./tools";

/** What the browser sends. Nothing in it can be trusted. */
export interface PastedKey {
  app?: unknown;
  /** The kind of key, such as `bearer`. */
  way?: unknown;
  /** What was typed, by the name of the field. */
  typed?: unknown;
  name?: unknown;
  /** Gives this saved login a new key, instead of making another one. */
  connectionId?: unknown;
}

export type SavedKey =
  | { id: string }
  /** By the name of the field. `name` is the name of the login. */
  | { problems: Record<string, string> }
  | { problem: string };

/** Tries a key at its app, if the app has a way to do that, and saves it. */
export async function saveKey(
  tools: LoginTools,
  workspaceId: string,
  sent: PastedKey,
): Promise<SavedKey> {
  const isShown = shownLogins(tools).some(({ app }) => app === sent.app);
  const login = tools.logins.find(({ app }) => isShown && app === sent.app);
  const way =
    login?.kind === "key" ? login.ways.find(({ id }) => id === sent.way) : null;
  if (login?.kind !== "key" || !way) {
    return { problem: "This kind of login does not exist." };
  }

  const isNew = sent.connectionId === undefined;
  const typedName = String(sent.name ?? "").trim();
  const read = readKey(way, Object(sent.typed));
  const problems = "problems" in read ? { ...read.problems } : {};
  if (isNew && !login.account && !typedName) {
    problems.name = "Name is required";
  } else if (typedName.length > LONGEST_NAME) {
    problems.name = `A name has at most ${LONGEST_NAME} characters`;
  }
  if ("problems" in read || Object.keys(problems).length > 0) {
    return { problems };
  }

  const { secrets } = read;
  let account: Account | null = null;
  try {
    if (login.account) {
      account = await readAccount(tools.http, login.account, secrets);
    } else if (way.check) {
      await askWith(tools.http, way.check, secrets);
    }
  } catch (error) {
    const company = login.ways.length === 1 ? login.name : way.name;
    return {
      problem:
        error instanceof PermanentError
          ? `${company} did not accept this key. Check it and try again.`
          : `${company} could not be reached, so nothing was saved. Try again in a moment.`,
    };
  }
  const sealed = await sealSecrets(tools, workspaceId, secrets);
  if ("problem" in sealed) return sealed;

  const { app } = login;
  if (isNew) {
    const name = typedName || account?.name || login.name;
    return saveLogin(tools.database, {
      workspaceId,
      app,
      name: name.slice(0, LONGEST_NAME),
      account,
      scopes: [],
      sealed,
    });
  }
  const connectionId = String(sent.connectionId);
  const replaced = await replaceSecret(tools.database, {
    workspaceId,
    connectionId,
    app,
    account,
    scopes: [],
    sealed,
  });
  switch (replaced) {
    case "replaced":
      return { id: connectionId };
    case "other-account":
      return {
        problem: `This key belongs to another account${account ? `, ${account.name}` : ""}. Workflows that use this login would then work there. Save it as a new one instead.`,
      };
    case null:
      return { problem: NOT_FOUND };
  }
}

export const NOT_FOUND =
  "This login was not found. Someone may have deleted it.";
