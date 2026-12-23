import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import type { LoginChoice } from "../../apps/web/credentials/shown-logins";

export const FILES = "https://www.googleapis.com/auth/drive.file";
export const LEADS = "1LeadsLeadsLeadsLeadsLeadsLeadsLeads";
export const BILLS = "1BillsBillsBillsBillsBillsBillsBills";

interface PlayedTab {
  sheetId: number;
  title: string;
  /** The first row. */
  names: string[];
  sheetType?: string;
}

/** Everything that a page may meet at Google, played for one test. */
export interface PlayedGoogle {
  /** Who chooses an account in Google's window, or null to close it. */
  person: string | null;
  files: Record<string, { name: string; tabs: PlayedTab[] }>;
  /** What the page told Google. */
  asked: {
    logins: { login_hint: string; prompt: string; scope: string }[];
    pickers: Record<string, unknown>[];
    /** The addresses that were read, without what is before the id. */
    reads: string[];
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
    page: null,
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
 * the two APIs that the page reads, as Google's documentation describes them.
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
    asked: { logins: [], pickers: [], reads: [] },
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
  await page.exposeFunction("playedPicker", (options: object) => {
    google.asked.pickers.push({ ...options });
    return Object.entries(google.files).map(([id, { name }]) => ({ id, name }));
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
  await page.route(
    "https://sheets.googleapis.com/v4/spreadsheets/**",
    (route) => {
      const { pathname } = new URL(route.request().url());
      const asked = decodeURIComponent(pathname).replace(
        "/v4/spreadsheets/",
        "",
      );
      if (route.request().method() !== "OPTIONS")
        google.asked.reads.push(asked);
      const [id = "", , range] = asked.split("/");
      const file = google.files[id];
      const refuse = (status: number) =>
        route.fulfill({
          status,
          headers: cors,
          json: { error: { code: status } },
        });
      if (!file) return refuse(404);
      if (!range) {
        return route.fulfill({
          headers: cors,
          json: {
            properties: { title: file.name },
            sheets: file.tabs.map(({ names: _, ...properties }) => ({
              properties,
            })),
          },
        });
      }
      const title = /^'(.*)'!1:1$/.exec(range)?.[1]?.replaceAll("''", "'");
      const tab = file.tabs.find((tab) => tab.title === title);
      if (!tab) return refuse(400);
      return route.fulfill({
        headers: cors,
        json: { range, ...(tab.names.length > 0 && { values: [tab.names] }) },
      });
    },
  );
  return google;
}
