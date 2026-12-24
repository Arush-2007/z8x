import type { Payment, PlanUse } from "@z8x/adapters/postgres";
import { limits, type Plan, planNames } from "@z8x/core/limits";

const DAY = { day: "numeric", month: "long", year: "numeric" } as const;
const TIME = { hour: "2-digit", minute: "2-digit" } as const;

const count = (many: number) => many.toLocaleString("en");
/** Written the same way on the server and in every browser. */
export const dayOf = (date: Date, timeZone: string) =>
  date.toLocaleDateString("en-GB", { ...DAY, timeZone });
export const dayAndTime = (date: Date, timeZone: string) =>
  date.toLocaleString("en-GB", { ...DAY, ...TIME, timeZone });

/** Until when the plan goes on, and what happens then. */
export function planEndText({
  plan,
  paidUntil,
  hasEnded,
  paymentsEndAt,
  timeZone,
}: PlanUse): string {
  if (!paidUntil) return "It has no end.";
  const end = dayAndTime(paidUntil, timeZone);
  if (hasEnded) {
    return `It ended on ${end}. Events that arrive now are kept for ${limits.daysEventsAreKept} days. Once you have paid, runs that were held go on by themselves.`;
  }
  if (plan === "trial") {
    return `It is free until ${end}. After that, your workflows stop until you choose a plan.`;
  }
  // The owner can also set the end by hand, to any day.
  if (!paymentsEndAt || paymentsEndAt >= paidUntil) {
    return `It goes on until ${end}.`;
  }
  return `It is paid until ${dayOf(paymentsEndAt, timeZone)}. Without another payment, your workflows stop on ${end}.`;
}

/** How much of the month is used, and when it begins again. */
export const useTexts = ({
  plan,
  runs,
  testRuns,
  nextMonth,
  timeZone,
}: PlanUse) => ({
  runs: `${count(runs)} of ${count(limits.runsPerMonth[plan])}`,
  testRuns: `${count(testRuns)} of ${count(limits.testRunsPerMonth)}`,
  nextMonth: `Both counts start again on ${dayAndTime(nextMonth, timeZone)}.`,
});

/** What a plan has that another may not have. */
export function planFeatures(plan: Plan): string[] {
  const minutes = limits.minutesBetweenChecks[plan];
  return [
    `${count(limits.runsPerMonth[plan])} runs a month`,
    limits.hasAiSteps[plan] ? "AI steps, with your own key" : "No AI steps",
    `Google Sheets checked every ${minutes === 1 ? "minute" : `${minutes} minutes`}`,
  ];
}

/** The same in every plan. */
export const EVERY_PLAN = `In every plan, you connect your own account for each app. Trying out a workflow is free, up to ${limits.testRunsPerMonth} times a month, and so is a check that finds nothing new. A split counts as one run for every ${limits.splitItemsPerRun} items.`;

/** For a server whose owner has set no text in `HOW_TO_PAY`. */
export const HOW_TO_PAY =
  "Plans are paid by hand for now. Write to the person who set up your account, and they tell you the price and how to pay.";

export function paymentTexts(
  { amountPaise, plan, source, paidAt, startsAt, endsAt }: Payment,
  timeZone: string,
) {
  const rupees = (amountPaise / 100).toLocaleString("en-IN", {
    minimumFractionDigits: amountPaise % 100 === 0 ? 0 : 2,
  });
  return {
    amount: `₹${rupees}`,
    title: `${planNames[plan]}, ${dayOf(startsAt, timeZone)} to ${dayOf(endsAt, timeZone)}`,
    paid: `Paid ${source === "by-hand" ? "by hand" : "with Razorpay"} on ${dayOf(paidAt, timeZone)}`,
  };
}
