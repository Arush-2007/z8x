import { listLogins } from "@z8x/adapters/postgres";
import { addDrafts } from "@z8x/adapters/postgres/owner";
import type { z } from "@z8x/core/node-format";
import {
  applicationCheckUp,
  internshipFinder,
  ownSettings,
} from "../internship-finder/workflows";
import {
  askWorkspace,
  confirm,
  Misunderstood,
  runCommand,
  type Terminal,
} from "./command";

/**
 * `npm run finder:add`: adds the two workflows of the internship finder to a
 * workspace, as drafts. Nothing runs before somebody publishes them.
 */
await runCommand(async (terminal, database) => {
  const { say } = terminal;
  const {
    id: workspaceId,
    name,
    people,
  } = await askWorkspace(terminal, database);
  const logins = await listLogins(database, { workspaceId, app: "google" });
  if (logins.length === 0) {
    say(
      "This workspace has no Google account yet. Connect one in z8x, under Credentials, and run this again.",
    );
    process.exitCode = 1;
    return;
  }
  for (const [at, login] of logins.entries()) {
    say(`  ${at + 1}. ${login.name} (${login.accountName ?? "unknown"})`);
  }
  const login = await terminal.ask(
    "The number of the Google account that owns the sheet and sends the emails:",
    (answer) => {
      const one = logins[Number(answer) - 1];
      if (!one) throw new Misunderstood("Type a number from the list.");
      return one;
    },
  );
  const own = { ...(await askSettings(terminal)), connectionId: login.id };
  const drafts = [
    { name: "Internship finder", draft: internshipFinder(own) },
    { name: "Application check-up", draft: applicationCheckUp(own) },
  ];
  say(`
${name} (${people.join(", ")})
  Adds:    ${drafts.map((one) => one.name).join(" and ")}, not published
  Sends:   from ${login.accountName ?? login.name}
  Tells:   ${own.ownerEmail} when a company is left out`);
  await confirm(terminal);
  await addDrafts(database, { workspaceId, drafts });
  say(
    "Saved. In each of the two, open a step that reads the sheet and choose the sheet there once, because Google lets z8x open only what you choose. Then publish.",
  );
});

function askSettings({ ask }: Terminal): Promise<z.infer<typeof ownSettings>> {
  return ask(
    "Paste the cell beside “Settings for z8x”, from the tab Links of the sheet:",
    (answer) => {
      // A spreadsheet may put a copied cell in quotes, and doubles those inside.
      const text = answer.startsWith('"')
        ? answer.slice(1, -1).replaceAll('""', '"')
        : answer;
      try {
        return ownSettings.parse(JSON.parse(text));
      } catch {
        throw new Misunderstood(
          "This is not that cell. Copy all of it, from { to }.",
        );
      }
    },
  );
}
