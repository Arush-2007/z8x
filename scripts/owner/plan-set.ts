import { endOfDay, setPlan } from "@z8x/adapters/postgres/owner";
import { type Plan, planNames } from "@z8x/core/limits";
import {
  askPlan,
  askWorkspace,
  confirm,
  Misunderstood,
  runCommand,
  stateOf,
  warnAboutAiSteps,
} from "./command";

const PLANS = Object.keys(planNames) as Plan[];

/** `npm run plan:set`: sets a plan and its end by hand, without a payment. */
await runCommand(async (terminal, database) => {
  const { say, ask } = terminal;
  const workspace = await askWorkspace(terminal, database);
  const workspaceId = workspace.id;
  const plan = await askPlan(terminal, PLANS, workspace.plan);
  const day = await ask(
    "Its last day, such as 2027-01-31, or never for a plan without an end, or Enter to keep the end:",
    (answer) => {
      const typed = answer.toLowerCase();
      if (typed === "" || typed === "never" || isDay(typed)) return typed;
      throw new Misunderstood("Type a day as year-month-day, or never.");
    },
  );
  const paidUntil =
    day === ""
      ? workspace.paidUntil
      : day === "never"
        ? null
        : await endOfDay(database, { workspaceId, day });

  say(`
${workspace.name} (${workspace.people.join(", ")})
  Now:  ${stateOf(workspace, workspace)}
  Then: ${stateOf({ plan, paidUntil }, workspace)}`);
  if (paidUntil && paidUntil <= new Date()) {
    say("  Note: that is over, so its workflows stop at once.");
  }
  await warnAboutAiSteps(terminal, database, workspaceId, plan);
  await confirm(terminal);
  await setPlan(database, { workspaceId, plan, paidUntil });
  say("Saved.");
});

/** Whether it is a day that exists. JavaScript takes 31 February for 3 March. */
function isDay(text: string): boolean {
  if (!/^20\d\d-\d\d-\d\d$/.test(text)) return false;
  const day = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(text);
}
