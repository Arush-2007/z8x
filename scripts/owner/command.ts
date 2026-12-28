import { existsSync } from "node:fs";
import { createInterface } from "node:readline";
import {
  connectDatabase,
  type Database,
  databaseUrl,
  readPlanUse,
} from "@z8x/adapters/postgres";
import {
  type FoundWorkspace,
  findWorkspaces,
  workflowsBeyondPlan,
} from "@z8x/adapters/postgres/owner";
import { limits, type Plan, planNames } from "@z8x/core/limits";
import { nodes } from "@z8x/nodes";

/** The person closed the terminal's input, or did not say yes. */
class Cancelled extends Error {}

const WORKSPACES_SHOWN = 20;

export interface Terminal {
  say(text: string): void;
  /**
   * Asks until `read` understands the answer. `read` returns what it means, or
   * throws an error that says what is wrong with it.
   */
  ask<T>(question: string, read: (answer: string) => T): Promise<T>;
}

/** Runs one of the owner's commands on the database of the settings. */
export async function runCommand(
  command: (terminal: Terminal, database: Database) => Promise<void>,
): Promise<void> {
  if (existsSync(".env")) process.loadEnvFile(".env");
  const url = databaseUrl(process.env);
  if (!url) throw new Error("DATABASE_URL is not set");
  const input = createInterface({ input: process.stdin });
  const lines = input[Symbol.asyncIterator]();
  const say = (text: string) => console.log(text);
  const database = connectDatabase(url);
  try {
    say(`Database: ${new URL(url).host}${new URL(url).pathname}\n`);
    await command(
      {
        say,
        async ask(question, read) {
          for (;;) {
            process.stdout.write(`${question} `);
            const { value, done } = await lines.next();
            if (done) throw new Cancelled();
            try {
              return read(value.trim());
            } catch (error) {
              if (!(error instanceof Misunderstood)) throw error;
              say(error.message);
            }
          }
        },
      },
      database,
    );
  } catch (error) {
    if (!(error instanceof Cancelled)) throw error;
    say("\nNothing was changed.");
    process.exitCode = 1;
  } finally {
    input.close();
    await database.$disconnect();
  }
}

/** An answer that `ask` asks for again, and why. */
export class Misunderstood extends Error {}

export async function askWorkspace(
  { say, ask }: Terminal,
  database: Database,
): Promise<FoundWorkspace> {
  for (;;) {
    const search = await ask(
      "Whose workspace? Part of an email address or of its name, or Enter for the newest:",
      (answer) => answer,
    );
    const found = await findWorkspaces(database, {
      search,
      atMost: WORKSPACES_SHOWN,
    });
    if (found.length === 0) {
      say("There is none like that.");
      continue;
    }
    for (const [at, one] of found.entries()) {
      say(`  ${at + 1}. ${describe(one)}`);
    }
    if (found.length === WORKSPACES_SHOWN) {
      say("There may be more. Type more of the address to find them.");
    }
    const chosen = await ask(
      "Its number, or Enter to search again:",
      (answer) => {
        if (answer === "") return null;
        const one = found[Number(answer) - 1];
        if (!one) throw new Misunderstood("Type a number from the list.");
        return one;
      },
    );
    if (chosen) return chosen;
  }
}

const describe = (workspace: FoundWorkspace) =>
  `${workspace.name} (${workspace.people.join(", ") || "nobody"}): ${stateOf(workspace, workspace)}`;

/** Such as “Basic, until 20 January 2027 at 14:05”. */
export const stateOf = (
  { plan, paidUntil }: { plan: Plan; paidUntil: Date | null },
  { timeZone }: { timeZone: string },
) =>
  `${planNames[plan]}, ${paidUntil ? `until ${showTime(paidUntil, timeZone)}` : "without an end"}`;

export const showTime = (time: Date, timeZone: string) =>
  time.toLocaleString("en-GB", {
    timeZone,
    dateStyle: "long",
    timeStyle: "short",
  });

/** The plan with this name, if it is one of those `offered`. */
export function planFrom(offered: readonly Plan[], answer: string): Plan {
  const plan = offered.find((one) => one === answer.toLowerCase());
  if (!plan) throw new Misunderstood("Type one of these names.");
  return plan;
}

const SMALLEST_FIRST = Object.keys(planNames) as Plan[];

/** Says what the customer loses, or still does not have, with the new plan. */
export async function warnAboutPlan(
  { say }: Terminal,
  database: Database,
  workspace: FoundWorkspace,
  plan: Plan,
): Promise<void> {
  const { id: workspaceId, plan: old, paidUntil, timeZone } = workspace;
  const { runs, nextMonth } = await readPlanUse(database, { workspaceId });
  const most = limits.runsPerMonth[plan];
  say(
    `  Used:    ${runs.toLocaleString("en")} runs this month, of ${most.toLocaleString("en")} in ${planNames[plan]}`,
  );
  if (runs >= most) {
    say(
      `  Note: the runs of this month are used up. New ones do not start before ${showTime(nextMonth, timeZone)}, and events that arrive until then are kept.`,
    );
  }
  const isSmaller = SMALLEST_FIRST.indexOf(plan) < SMALLEST_FIRST.indexOf(old);
  if (isSmaller && (!paidUntil || paidUntil > new Date())) {
    say(
      `  Note: this is a smaller plan. ${planNames[old]} ends now${paidUntil ? `, not on ${showTime(paidUntil, timeZone)}, and the time that is left goes on as ${planNames[plan]}` : ""}.`,
    );
  }
  const aiNodes = nodes.all.filter(({ usesAi }) => usesAi);
  const names = await workflowsBeyondPlan(database, {
    workspaceId,
    plan,
    aiNodes: aiNodes.map(({ type }) => type),
  });
  if (names.length === 0) return;
  say(
    `  Note: ${planNames[plan]} has no AI steps. These published workflows have one, and go on running until they are published again: ${names.join(", ")}`,
  );
}

/** Goes on only after a clear yes, or another word that the question asks for. */
export const confirm = (
  { ask }: Terminal,
  question = "Save this? Type yes:",
  word = "yes",
): Promise<void> =>
  ask(question, (answer) => {
    if (answer.toLowerCase() !== word.toLowerCase()) throw new Cancelled();
  });
