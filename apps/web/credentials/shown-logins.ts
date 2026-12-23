import {
  type BrowserClient,
  browserClientOf,
  clientOf,
  type KeyField,
  type Login,
} from "@z8x/core/connections";
import type { LoginTools } from "./tools";

/** A way to log in, as a screen shows it. It holds nothing but texts. */
export interface ShownLogin {
  app: string;
  name: string;
  icon: string;
  description: string;
  /** Whether the person logs in at the app, or pastes a key here. */
  kind: "app" | "key";
  /** False while the platform is not set up for this app. */
  isAvailable: boolean;
  /** What each permission allows, for people. */
  scopeNames: Record<string, string>;
  /** For choosing a file in the app's own window. None of it is a secret. */
  browser: BrowserClient | null;
  /** Where a key is made, and how. */
  page: { url: string; how: string } | null;
  /** The kinds of keys. Empty for an app. */
  ways: ShownWay[];
  /** The app says whose key it is, so nobody has to name it. */
  hasOwnName: boolean;
}

export interface ShownWay {
  id: string;
  name: string;
  fields: ShownField[];
}

export type ShownField = Pick<
  KeyField,
  "name" | "title" | "placeholder" | "help" | "isSecret"
>;

/** What the panel of a step reads about the login it needs. */
export interface LoginChoice {
  login: ShownLogin;
  saved: SavedChoice[];
}

/** A saved login that a step may use. */
export interface SavedChoice {
  id: string;
  name: string;
  accountName: string | null;
  /** What the person allowed at the app. */
  scopes: string[];
  /** The app did not accept it the last time. */
  isRefused: boolean;
}

type Listed = Pick<LoginTools, "logins" | "nodes" | "env">;

/** Only the logins that a node uses today. Others would connect to nothing. */
export function shownLogins({ logins, nodes, env }: Listed): ShownLogin[] {
  const used = new Set(nodes.all.map(({ connection }) => connection?.app));
  return logins.flatMap((login) =>
    used.has(login.app) ? [describe(login, env)] : [],
  );
}

function describe(login: Login, env: Listed["env"]): ShownLogin {
  const { app, name, icon, description, kind } = login;
  const isKey = kind === "key";
  return {
    app,
    name,
    icon,
    description,
    kind,
    isAvailable: isKey || clientOf(login, env) !== null,
    scopeNames: (!isKey && login.scopeNames) || {},
    browser: isKey ? null : browserClientOf(login, env),
    page: (isKey && login.page) || null,
    ways: isKey
      ? login.ways.map((way) => ({
          id: way.id,
          name: way.name,
          fields: way.fields.map(
            ({ name, title, placeholder, help, isSecret }) => ({
              name,
              title,
              placeholder,
              help,
              isSecret,
            }),
          ),
        }))
      : [],
    hasOwnName: login.account !== undefined,
  };
}
