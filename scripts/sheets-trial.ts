import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { type JsonObject, workflowDraft } from "@z8x/core/contracts";
import { nodes } from "@z8x/nodes";
import {
  databaseUrl,
  localDatabaseUrl,
} from "../packages/adapters/postgres/address";
import { connectDatabase } from "../packages/adapters/postgres/client";

/**
 * Only for trying the Google Sheets step on a real sheet. Not for `main`.
 *
 * `database` gives this folder a database of its own. `workflow` makes a workflow
 * with every action, for the two tabs that are chosen in a workflow “Start”.
 */
const [what] = process.argv.slice(2);
if (what === "database") giveOwnDatabase();
else if (what === "workflow") await makeWorkflow();
else throw new Error("Write “database” or “workflow” behind it");

function giveOwnDatabase() {
  if (!existsSync(".env")) throw new Error("This folder has no .env yet");
  process.loadEnvFile(".env");
  const url = localDatabaseUrl(
    process.env.POSTGRES_PORT || "5432",
    "z8x_sheets_trial",
  );
  const others = readFileSync(".env", "utf8")
    .split(/\r?\n/)
    .filter((line) => !line.startsWith("DATABASE_URL="));
  writeFileSync(
    ".env",
    `${others.join("\n").trimEnd()}\nDATABASE_URL=${url}\n`,
  );
  console.log("This folder has a database of its own now.");
}

async function makeWorkflow() {
  process.loadEnvFile(".env");
  const url = databaseUrl(process.env);
  if (!url?.endsWith("/z8x_sheets_trial")) {
    throw new Error("Run it with “database” first");
  }
  const database = connectDatabase(url);
  try {
    const saved = await database.workflow.findMany({
      orderBy: { updatedAt: "desc" },
      select: { workspaceId: true, draft: true },
    });
    const chosen = saved.flatMap(({ workspaceId, draft }) => {
      const steps = workflowDraft
        .parse(draft)
        .steps.filter(({ type }) => type === "google-sheets");
      const on = (tab: string) =>
        steps.find(
          ({ settings }) => (settings.seen as { tab?: string })?.tab === tab,
        );
      const [jobs, chips] = [on("Jobs"), on("Chips")];
      return jobs && chips ? { workspaceId, jobs, chips } : [];
    })[0];
    if (!chosen) {
      throw new Error(
        "Found no workflow with two Google Sheets steps, one on the tab Jobs and one on the tab Chips. Save both steps, wait a few seconds, and try again",
      );
    }
    const { workspaceId, jobs, chips } = chosen;
    const onTab = ({ settings, connectionId }: typeof jobs) => ({
      connectionId,
      tab: {
        spreadsheetId: settings.spreadsheetId ?? "",
        sheetId: settings.sheetId ?? "",
        seen: settings.seen ?? {},
      },
    });
    const steps = [
      ...trialOf("jobs").map((step) => ({ ...step, on: onTab(jobs) })),
      ...trialOf("chips").map((step) => ({ ...step, on: onTab(chips) })),
    ].map(({ on: { connectionId, tab }, id, name, settings }) => ({
      id,
      name,
      type: "google-sheets",
      version: 1,
      connectionId,
      settings: { ...tab, ...settings },
    }));
    for (const { name, settings } of steps) {
      const read = nodes.find("google-sheets", 1)?.input.safeParse(settings);
      if (read?.success) continue;
      const why = read?.error.issues.map(({ message }) => message).join(", ");
      throw new Error(`${name}: ${why}`);
    }
    const all = ["trigger", ...steps.map(({ id }) => id)];
    const name = "Sheets trial";
    const draft = workflowDraft.parse({
      inputs: [],
      steps: [
        {
          id: "trigger",
          name: "START",
          type: "manual-trigger",
          version: 1,
          settings: {},
        },
        ...steps,
      ],
      // One after the other, so that nothing changes the sheet at the same time.
      lines: all.slice(1).flatMap((to, n) => {
        const from = all[n] ?? "";
        const settings = steps.find(({ id }) => id === from)?.settings;
        const { branches } = nodes.find("google-sheets", 1) ?? {};
        const ways =
          settings && typeof branches === "function"
            ? branches(settings as JsonObject)
            : [];
        return (ways.length > 0 ? ways : [null]).map((branch) => ({
          from,
          to,
          branch,
        }));
      }),
      layout: Object.fromEntries(
        all.map((id, n) => [
          id,
          { x: (n % 5) * 220, y: Math.floor(n / 5) * 200 },
        ]),
      ),
    });
    await database.workflow.deleteMany({ where: { workspaceId, name } });
    await database.workflow.create({ data: { workspaceId, name, draft } });
    console.log(
      `Made the workflow “${name}” with ${steps.length} Google Sheets steps. Reload the page with the workflows and open it.`,
    );
  } finally {
    await database.$disconnect();
  }
}

/** The steps on one tab, in their order. */
function trialOf(tab: "jobs" | "chips") {
  const is = (column: string, compareTo: string, operator = "equals") => ({
    column,
    operator,
    compareTo,
  });
  if (tab === "chips") {
    return [
      {
        id: "chips",
        name: "TYPES_IN_TABLE",
        settings: {
          action: "format",
          columnTypes: [
            { columns: ["OWNER"], type: "people" },
            { columns: ["DOCUMENT"], type: "file" },
            { columns: ["STOCK"], type: "finance" },
            { columns: ["CITY"], type: "place" },
            { columns: ["STARS"], type: "rating" },
            {
              columns: ["STATE"],
              type: "dropdown",
              options: ["Open", "Closed"],
            },
            { columns: ["COST"], type: "currency", amountsAs: "rupees" },
            { columns: ["READY"], type: "checkbox" },
            { columns: ["UNTIL"], type: "date" },
          ],
        },
      },
    ];
  }
  return [
    {
      id: "add_bottom",
      name: "ADD_AT_BOTTOM",
      settings: {
        action: "add",
        values: {
          NAME: "Sun Traders",
          PHONE: "9000000011",
          KM: "250000",
          "TOTAL AMOUNT": "12500000.5",
          "PAID AMOUNT": "0",
          "DUE DATE": "2027-01-31",
          STATUS: "Pending",
          NOTE: "added at the bottom",
        },
        serialNumbers: [{ column: "JOB NO", start: "1800", digits: "4" }],
        position: "bottom",
      },
    },
    {
      id: "add_group",
      name: "ADD_UNDER_GROUP",
      settings: {
        action: "add",
        values: {
          NAME: "Moon Motors",
          PHONE: "9000000012",
          "TOTAL AMOUNT": "8000",
          "PAID AMOUNT": "8000",
          STATUS: "Paid",
          NOTE: "added under its group",
        },
        serialNumbers: [{ column: "JOB NO", start: "1800", digits: "4" }],
        position: "under-group",
        groupConditions: [is("NAME", "Moon Motors")],
      },
    },
    {
      id: "find_highest",
      name: "FIND_HIGHEST",
      settings: {
        action: "find",
        rows: "matching",
        findConditions: [is("NAME", "Star Fleet")],
        take: "highest",
        highestIn: "JOB NO",
      },
    },
    {
      id: "update_row",
      name: "UPDATE_ROW",
      settings: {
        action: "update",
        updateConditions: [is("PHONE", "9000000004")],
        ifSeveralToUpdate: "stop",
        values: {
          STATUS: "Paid",
          NOTE: "highest of Star Fleet is @<find_highest.row.JOB NO>@",
        },
      },
    },
    {
      id: "delete_row",
      name: "DELETE_ROW",
      settings: {
        action: "delete",
        deleteConditions: [is("NOTE", "delete me")],
        ifSeveralToDelete: "stop",
      },
    },
    {
      id: "types",
      name: "COLUMN_TYPES",
      settings: {
        action: "format",
        columnTypes: [
          { columns: ["KM"], type: "number", numbersAs: "unit", unit: "km" },
          { columns: ["SHARE"], type: "percent" },
          { columns: ["TOTAL AMOUNT"], type: "currency", amountsAs: "rupees" },
          {
            columns: ["PAID AMOUNT"],
            type: "currency",
            amountsAs: "rupees-paise",
          },
          { columns: ["PHONE"], type: "text" },
          { columns: ["DUE DATE"], type: "date" },
          { columns: ["SEEN AT"], type: "date-time" },
          { columns: ["OPENS"], type: "time" },
          {
            columns: ["STATUS"],
            type: "dropdown",
            options: ["Pending", "Paid"],
          },
          { columns: ["DONE"], type: "checkbox" },
        ],
      },
    },
    {
      id: "styles",
      name: "STYLES_AND_RULE",
      settings: {
        action: "format",
        styles: [
          {
            rows: "heading",
            background: "#1F3864",
            textColour: "#FFFFFF",
            bold: true,
          },
          {
            rows: "matching",
            conditions: [is("STATUS", "Paid")],
            background: "#D9EAD3",
          },
          {
            rows: "matching",
            conditions: [is("DUE DATE", "2027-01-01", "before")],
            columns: ["DUE DATE"],
            textColour: "#CC0000",
            strikethrough: true,
          },
          {
            rows: "every",
            columns: ["CITY"],
            italic: true,
            underline: true,
            capitals: true,
          },
        ],
        customRules: [
          {
            formula: "=AND([TOTAL AMOUNT] > 0, [PAID AMOUNT] = 0)",
            columns: ["NAME"],
            background: "#FCE8B2",
          },
        ],
      },
    },
  ];
}
