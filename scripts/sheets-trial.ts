import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { type JsonObject, workflowDraft } from "@z8x/core/contracts";
import { nodes } from "@z8x/nodes";
import {
  databaseUrl,
  localDatabaseUrl,
} from "../packages/adapters/postgres/address";
import { connectDatabase } from "../packages/adapters/postgres/client";
import { TRIAL } from "./sheets-trial-steps";

/**
 * Only for trying the Google Sheets step on a real sheet. Not for `main`.
 *
 * `database` gives this folder a database of its own. `workflow` makes a workflow
 * with what is new, for the tabs Orders and Chips that some steps of this database use.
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
    const all = saved.flatMap(({ workspaceId, draft }) =>
      workflowDraft
        .parse(draft)
        .steps.filter(({ type }) => type === "google-sheets")
        .map((step) => ({ ...step, workspaceId })),
    );
    const on = (tab: string) => {
      const step = all.find(
        ({ settings }) => (settings.seen as { tab?: string })?.tab === tab,
      );
      if (step) return step;
      throw new Error(
        `Found no Google Sheets step on the tab ${tab}. Save it, wait a few seconds, and try again`,
      );
    };
    const tabs = { Orders: on("Orders"), Chips: on("Chips") };
    if (tabs.Orders.settings.headingRow !== 3) {
      throw new Error(
        "The step on the tab Orders needs 3 as its heading row. Save it, wait a few seconds, and try again",
      );
    }
    const { workspaceId } = tabs.Orders;
    const steps = TRIAL.map(({ id, name, tab, settings }) => {
      const { connectionId, settings: chosen } = tabs[tab];
      const { spreadsheetId = "", sheetId = "", seen = {} } = chosen;
      return {
        id,
        name,
        type: "google-sheets",
        version: 1,
        connectionId,
        settings: {
          spreadsheetId,
          sheetId,
          seen,
          headingRow: chosen.headingRow ?? 1,
          ...settings,
        },
      };
    });
    for (const { name, settings } of steps) {
      const read = nodes.find("google-sheets", 1)?.input.safeParse(settings);
      if (read?.success) continue;
      const why = read?.error.issues.map(({ message }) => message).join(", ");
      throw new Error(`${name}: ${why}`);
    }
    const order = ["trigger", ...steps.map(({ id }) => id)];
    const name = "Sheets trial 2";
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
      lines: order.slice(1).flatMap((to, n) => {
        const from = order[n] ?? "";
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
        order.map((id, n) => [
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
