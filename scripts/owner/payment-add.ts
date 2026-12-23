import { randomUUID } from "node:crypto";
import { savePayment } from "@z8x/adapters/postgres";
import { nextPeriod } from "@z8x/adapters/postgres/owner";
import { limits, type Plan, planNames } from "@z8x/core/limits";
import {
  askWorkspace,
  confirm,
  Misunderstood,
  planFrom,
  runCommand,
  showTime,
  stateOf,
  warnAboutPlan,
} from "./command";

const PLANS: readonly Plan[] = ["basic", "ai-own-key", "ai-included"];
const MOST_MONTHS = 24;

/** `npm run payment:add`: enters a payment that a customer made to the owner. */
await runCommand(async (terminal, database) => {
  const { say, ask } = terminal;
  const workspace = await askWorkspace(terminal, database);
  const { id: workspaceId, timeZone } = workspace;
  const plan = await ask(`Plan (${PLANS.join(", ")}):`, (answer) =>
    planFrom(PLANS, answer),
  );
  const amountPaise = await ask("Amount in rupees, such as 2000:", (answer) => {
    if (!/^\d{1,7}(\.\d{1,2})?$/.test(answer) || Number(answer) === 0) {
      throw new Misunderstood("Type only the number, such as 2000 or 799.50.");
    }
    return Math.round(Number(answer) * 100);
  });
  const months = await ask("For how many months?", (answer) => {
    const count = Number(answer);
    if (!Number.isInteger(count) || count < 1 || count > MOST_MONTHS) {
      throw new Misunderstood(`Type a number from 1 to ${MOST_MONTHS}.`);
    }
    return count;
  });
  const reference = await ask(
    "Number of the payment, such as the UPI reference, so that it is never entered twice. Enter if there is none:",
    // Banks and people write the same number with other spaces and letters.
    (answer) => answer.replace(/\s/g, "").toUpperCase(),
  );
  const note = await ask(
    "A note for yourself, which the customer does not see, or Enter:",
    (answer) => answer || undefined,
  );

  const period = await nextPeriod(database, { workspaceId, months });
  const show = (time: Date) => showTime(time, timeZone);
  say(`
${workspace.name} (${workspace.people.join(", ")})
  Payment: ₹${(amountPaise / 100).toLocaleString("en-IN")} for ${planNames[plan]}
  Covers:  ${show(period.startsAt)} to ${show(period.endsAt)}
  Now:     ${stateOf(workspace, workspace)}
  Then:    ${stateOf({ plan, paidUntil: period.paidUntil }, workspace)}${period.paidUntil ? `, with ${limits.daysOfGrace} days of grace` : ""}`);
  if (!period.paidUntil) {
    say(
      "  Note: this workspace has a plan without an end, and this payment does not give it one. Use npm run plan:set for that.",
    );
  }
  await warnAboutPlan(terminal, database, workspace, plan);
  await confirm(terminal);

  const isSaved = await savePayment(database, {
    workspaceId,
    source: "by-hand",
    sourceId: reference || randomUUID(),
    plan,
    amountPaise,
    paidAt: new Date(),
    startsAt: period.startsAt,
    endsAt: period.endsAt,
    note,
  });
  say(
    isSaved
      ? "Saved. Runs that were held go on now."
      : "Nothing was changed: a payment with this number is saved already.",
  );
  if (!isSaved) process.exitCode = 1;
});
