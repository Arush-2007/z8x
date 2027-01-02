import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import type { AskedTable, TableAnswer } from "@z8x/core/contracts";
import { nodes } from "@z8x/nodes";
import type { LoginChoice } from "../../apps/web/credentials/shown-logins";
import { FakeForms, type Part } from "../google-forms/fake-forms";
import { FakeGoogle } from "../google-sheets/fake-google";
import { connection } from "../google-sheets/setup";

export const FILES = "https://www.googleapis.com/auth/drive.file";
export const LEADS = "1LeadsLeadsLeadsLeadsLeadsLeadsLeads";
export const BILLS = "1BillsBillsBillsBillsBillsBillsBills";
export const TEST_DRIVE = "1DriveDriveDriveDriveDriveDriveDrive";
/** The settings of a step whose tab, the first one below, was read before. */
export const chosen = {
  spreadsheetId: LEADS,
  sheetId: "0",
  // In another order than the panel's, as Postgres gives it back.
  seen: {
    tab: "Asha's leads",
    spreadsheet: "Leads 2026",
    columns: ["Name", "Phone no.", "Status"],
    connectionId: "asha",
  },
};

type WantedTable = Omit<AskedTable, "id" | "workspaceId">;

interface PlayedTab {
  sheetId: number;
  title: string;
  /** The first row, or the one after those in `above`. */
  names: string[];
  /** Rows that stand above the names. */
  above?: string[][];
  sheetType?: string;
}

/** Everything that a page may meet at Google, played for one test. */
export interface PlayedGoogle {
  /** Who chooses an account in Google's window, or null to close it. */
  person: string | null;
  files: Record<string, { name: string; tabs: PlayedTab[] }>;
  forms: Record<string, { name: string; parts: Part[] }>;
  /** What the page told Google. */
  asked: {
    logins: { login_hint: string; prompt: string; scope: string }[];
    pickers: Record<string, unknown>[];
    /** What the page asked the worker to read with the saved login. */
    tables: WantedTable[];
  };
}

/** The panel's own question: which Google accounts are connected. */
export const googleChoice = (...emails: string[]): LoginChoice => ({
  login: {
    app: "google",
    name: "Google",
    icon: "google.svg",
    description: "Google Sheets",
    kind: "app",
    isAvailable: true,
    browser: { clientId: "123-ours.apps.googleusercontent.com", key: "key-1" },
    ways: [],
    scopeNames: {},
    hasOwnName: true,
  },
  saved: emails.map((email) => ({
    id: email.split("@")[0] ?? "",
    name: email,
    accountName: email,
    scopes: [FILES],
    isRefused: false,
  })),
});

/**
 * Plays Google's two scripts, its file picker in a frame of another website, and
 * the API that says whose window it was, as Google's documentation describes them.
 */
export async function playGoogle(
  page: Page,
  { choice = googleChoice("asha@example.com") } = {},
): Promise<PlayedGoogle> {
  const google: PlayedGoogle = {
    person: "asha@example.com",
    files: {
      [LEADS]: {
        name: "Leads 2026",
        tabs: [
          {
            sheetId: 0,
            title: "Asha's leads",
            names: ["Name", "Phone no.", "Status"],
          },
          { sheetId: 7, title: "Old", names: ["Name", "", "Name"] },
          { sheetId: 9, title: "Chart", names: [], sheetType: "OBJECT" },
        ],
      },
      [BILLS]: {
        name: "Bills",
        tabs: [{ sheetId: 0, title: "All", names: ["No.", "Amount"] }],
      },
    },
    forms: {
      [TEST_DRIVE]: {
        name: "Test drive",
        parts: [
          { title: "About you" },
          { title: "Name", id: "1a" },
          { title: "Phone", id: "2b" },
          { title: "Phone", id: "3c" },
        ],
      },
    },
    asked: { logins: [], pickers: [], tables: [] },
  };
  await page.route("**/api/connections*app=google*", (route) =>
    route.fulfill({ json: choice }),
  );
  await page.exposeFunction(
    "playedLogin",
    (options: PlayedGoogle["asked"]["logins"][number]) => {
      google.asked.logins.push(options);
      return google.person;
    },
  );
  await page.exposeFunction("playedPicker", (options: { views: string[] }) => {
    google.asked.pickers.push({ ...options });
    const isForms = options.views.every((view) => view.startsWith("forms "));
    const shown = isForms ? google.forms : google.files;
    return Object.entries(shown).map(([id, { name }]) => ({ id, name }));
  });

  const play = (address: string, file: string) =>
    page.route(address, (route) =>
      route.fulfill({
        path: fileURLToPath(new URL(`google/${file}`, import.meta.url)),
      }),
    );
  await play("https://accounts.google.com/gsi/client", "tokens.js");
  await play("https://apis.google.com/js/api.js", "picker.js");
  await play("https://docs.google.com/picker", "picker.html");

  const cors = {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "authorization",
  };
  await page.route("https://www.googleapis.com/drive/v3/about*", (route) => {
    const token = route.request().headers().authorization ?? "";
    const emailAddress = token.replace("Bearer token-of-", "");
    return route.fulfill({ headers: cors, json: { user: { emailAddress } } });
  });
  // The web app asks the worker, which reads with the saved login. Here the step's
  // own code reads, from the files above.
  await page.route("**/api/tables", async (route) => {
    const asked = route.request().postDataJSON() as WantedTable;
    google.asked.tables.push(asked);
    const sheets = new FakeGoogle();
    for (const [id, { name, tabs }] of Object.entries(google.files)) {
      sheets.names.set(id, name);
      sheets.put(
        id,
        ...tabs.map(({ names, above = [], ...tab }) => ({
          ...tab,
          rows: [...above, names],
        })),
      );
    }
    const forms = new FakeForms();
    for (const [id, { name, parts }] of Object.entries(google.forms)) {
      forms.put(id, name, ...parts);
    }
    const { type, version, file, tab, headingRow } = asked;
    const answer = await nodes
      .find(type, version)
      ?.readTable?.({
        file,
        tab,
        headingRow,
        connection,
        tools: { http: type === "google-form" ? forms : sheets },
      })
      .catch(({ message }: Error) => ({ problem: message }));
    return route.fulfill({ json: answer satisfies TableAnswer | undefined });
  });
  return google;
}
