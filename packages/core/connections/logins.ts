/**
 * How people give us access to each app, as data. A new app is one entry in
 * `logins`: the Credentials page, the settings panel, the two addresses for
 * logging in at an app and the renewal in the worker all read it.
 *
 * `connections.app` holds the `app` of an entry, and a node names it in its
 * `connection`.
 */
export type Login = AppLogin | KeyLogin;

interface Common {
  /** Permanent, because saved connections and nodes hold it. */
  app: string;
  /** What people call it, such as “Telegram”. */
  name: string;
  /** The name of a Lucide icon, or of a file in `public/logos`. */
  icon: string;
  /** One line for the Credentials page. */
  description: string;
}

/** The person logs in at the app itself (OAuth), and comes back. */
export interface AppLogin extends Common {
  kind: "app";
  /** Where the person logs in. */
  authorizeUrl: string;
  /** Where the answer is exchanged for tokens, and where they are renewed. */
  tokenUrl: string;
  /**
   * Asked for by every login, such as to read the account's name. What only some
   * nodes need stands in their `connection`, and is asked for at such a step.
   */
  scopes: string[];
  /** What each permission allows, for people. Unnamed ones are shown as they are. */
  scopeNames?: Record<string, string>;
  /** Between the permissions in the address. A space, if it is left out. */
  scopeSeparator?: string;
  /** More to ask for in the address, such as `access_type` at Google. */
  authorizeWith?: Record<string, string>;
  /**
   * How we prove at `tokenUrl` who we are: with a header, or with two fields of
   * the body.
   */
  clientAuth: "basic" | "body";
  /** For an app that takes no form at `tokenUrl`, such as Notion. */
  sendsJson?: boolean;
  /** The settings that hold our own id and secret at this app. */
  settings: {
    clientId: string;
    clientSecret: string;
    /**
     * For an app whose own window for choosing a file opens in the panel: the
     * setting with the key for it. Everybody can see that key and the id.
     */
    browserKey?: string;
  };
  account: AccountSource;
}

/** The person makes a key at the app and pastes it. */
export interface KeyLogin extends Common {
  kind: "key";
  page?: KeyPage;
  /** One, unless the same app takes different kinds of keys. */
  ways: KeyWay[];
  /** Tries the key before it is saved, and names it. Leave out if it cannot. */
  account?: AccountSource & { url: string };
}

/** Where the key is made, and how. */
export interface KeyPage {
  url: string;
  how: string;
}

export interface KeyWay {
  /** Saved with the secret, as `kind`. */
  id: string;
  name: string;
  fields: KeyField[];
  /** For a kind that is made at a place of its own. */
  page?: KeyPage;
  /**
   * An address that answers only to a key that works. It tries the key before it
   * is saved, at an app that does not say whose key it is.
   */
  check?: Pick<AccountSource, "headers"> & {
    url: string;
    /**
     * What the app says to a key that works but may not ask this. Such a key is
     * saved, because what it may do shows only when a step uses it.
     */
    limited?: string;
  };
}

export interface KeyField {
  /** Its name in `Connection.secrets`. Never `kind`. */
  name: string;
  title: string;
  placeholder?: string;
  help?: string;
  /** False for one that may be seen while it is typed, such as a user name. */
  isSecret: boolean;
  /** Spaces around it belong to it. They are cut off otherwise. */
  keepsSpaces?: boolean;
  /** What it must look like, and what to say when it does not. */
  must?: { match: RegExp; problem: string };
}

/**
 * Where to read whose account it is. `id` and `name` are places such as
 * `data.id`, in the answer of `url`, or in the answer with the tokens when there
 * is no `url`. Texts in `url` and `headers` may hold `@<name of a secret>@`.
 */
export interface AccountSource {
  url?: string;
  headers?: Record<string, string>;
  id: string;
  name: string;
}

export const WEB_LOGIN = "web-login";

/** What a header can carry. Anything else would fail at the first request. */
const inHeader = {
  match: /^[\x20-\x7e]+$/,
  problem: "It has a character that a key cannot have, such as a line break",
};

const apiKey: KeyField = {
  name: "key",
  title: "API key",
  isSecret: true,
  must: inHeader,
};

export const logins: readonly Login[] = [
  {
    kind: "app",
    app: "google",
    name: "Google",
    icon: "google.svg",
    description: "Google Sheets, Google Forms and Gmail",
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    // Only files that the person has chosen. Reading the account's name needs one
    // permission of Drive, and this is the smallest.
    scopes: ["https://www.googleapis.com/auth/drive.file"],
    scopeNames: {
      "https://www.googleapis.com/auth/drive.file":
        "Open the spreadsheets and forms that you choose",
      "https://www.googleapis.com/auth/gmail.send":
        "Send emails from your Gmail account",
    },
    // Without these two, Google gives no refresh token, or only the first time.
    authorizeWith: { access_type: "offline", prompt: "consent" },
    clientAuth: "body",
    settings: {
      clientId: "GOOGLE_CLIENT_ID",
      clientSecret: "GOOGLE_CLIENT_SECRET",
      browserKey: "GOOGLE_PICKER_KEY",
    },
    account: {
      url: "https://www.googleapis.com/drive/v3/about?fields=user(permissionId,emailAddress)",
      headers: { Authorization: "Bearer @<access_token>@" },
      id: "user.permissionId",
      name: "user.emailAddress",
    },
  },
  {
    kind: "key",
    app: WEB_LOGIN,
    name: "Web login",
    icon: "globe",
    description: "A key or password for any web address",
    ways: [
      {
        id: "bearer",
        name: "Bearer token",
        fields: [
          {
            name: "token",
            title: "Token",
            placeholder: "sk-...",
            help: "Sent as “Authorization: Bearer …”.",
            isSecret: true,
            must: inHeader,
          },
        ],
      },
      {
        id: "basic",
        name: "Name and password",
        fields: [
          {
            name: "username",
            title: "User name",
            isSecret: false,
            must: {
              match: /^[^:\p{Cc}]+$/u,
              problem: "A user name cannot have a colon",
            },
          },
          {
            name: "password",
            title: "Password",
            isSecret: true,
            keepsSpaces: true,
          },
        ],
      },
      {
        id: "header",
        name: "Header with a secret value",
        fields: [
          {
            name: "header",
            title: "Header",
            placeholder: "X-API-Key",
            isSecret: false,
            must: {
              // The client sets the ones named here by itself, or cannot send them.
              match:
                /^(?!(host|connection|content-length|transfer-encoding|expect|upgrade|keep-alive)$)[!#$%&'*+.^_`|~0-9a-z-]+$/i,
              problem: "This cannot be the name of a header",
            },
          },
          { name: "value", title: "Value", isSecret: true, must: inHeader },
        ],
      },
    ],
  },
  {
    kind: "key",
    app: "ai",
    name: "AI",
    icon: "brain-circuit",
    description: "A key for OpenAI, Anthropic or Google Gemini",
    ways: [
      {
        id: "openai",
        name: "OpenAI",
        fields: [{ ...apiKey, placeholder: "sk-..." }],
        page: {
          url: "https://platform.openai.com/api-keys",
          how: "Make an account at OpenAI, add credit under Billing, and create a secret key. A ChatGPT subscription does not include this.",
        },
        check: {
          url: "https://api.openai.com/v1/models",
          headers: { Authorization: "Bearer @<key>@" },
          // Listing models is a permission of its own. The status is 401 or 403.
          limited: "You have insufficient permissions",
        },
      },
      {
        id: "anthropic",
        name: "Anthropic (Claude)",
        fields: [{ ...apiKey, placeholder: "sk-ant-..." }],
        page: {
          url: "https://platform.claude.com/settings/keys",
          how: "Make an account at the Claude Console, add credit under Billing, and create a key. A Claude subscription does not include this.",
        },
        check: {
          url: "https://api.anthropic.com/v1/models?limit=1",
          headers: {
            "x-api-key": "@<key>@",
            "anthropic-version": "2026-10-21",
          },
        },
      },
      {
        id: "gemini",
        name: "Google Gemini",
        fields: [apiKey],
        page: {
          url: "https://aistudio.google.com/apikey",
          how: "Log in to Google AI Studio and create an API key. On the free plan, Google may use what you send to improve its products.",
        },
        check: {
          url: "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1",
          headers: { "x-goog-api-key": "@<key>@" },
        },
      },
    ],
  },
];

export const findLogin = (
  app: string,
  list: readonly Login[] = logins,
): Login | undefined => list.find((login) => login.app === app);

/** What people call an app, also one that is not in the list. */
export const nameOfApp = (app: string): string => findLogin(app)?.name ?? app;
