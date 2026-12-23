import type { PlanUse } from "@z8x/adapters/postgres";
import { expect, test } from "vitest";
import { paymentTexts, planEndText, planFeatures, useTexts } from "./texts";

const use: PlanUse = {
  plan: "basic",
  paidUntil: new Date("2027-01-24T08:30:00Z"),
  hasEnded: false,
  paymentsEndAt: new Date("2027-01-20T08:30:00Z"),
  timeZone: "Asia/Kolkata",
  runs: 1_234,
  testRuns: 7,
  nextMonth: new Date("2027-01-01T00:00:00Z"),
};

test("says until when a plan goes on", () => {
  expect(planEndText(use)).toBe(
    "It is paid until 20 January 2027. Without another payment, your workflows stop on 24 January 2027 at 14:00.",
  );
  const untilThen = "It goes on until 24 January 2027 at 14:00.";
  expect(planEndText({ ...use, paymentsEndAt: null })).toBe(untilThen);
  // The owner has set an earlier end by hand.
  const later = new Date("2027-03-01T00:00:00Z");
  expect(planEndText({ ...use, paymentsEndAt: later })).toBe(untilThen);
  expect(planEndText({ ...use, plan: "trial", paymentsEndAt: null })).toBe(
    "It is free until 24 January 2027 at 14:00. After that, your workflows stop until you choose a plan.",
  );
  expect(planEndText({ ...use, hasEnded: true })).toMatch(
    /^It ended on 24 January 2027 at 14:00. /,
  );
  expect(planEndText({ ...use, paidUntil: null })).toBe("It has no end.");
});

test("says how much is used, on the workspace's own clock", () => {
  expect(useTexts(use)).toEqual({
    runs: "1,234 of 1,000",
    testRuns: "7 of 500",
    // The month of the count begins at midnight in UTC.
    nextMonth: "Both counts start again on 1 January 2027 at 05:30.",
  });
});

test("says what each plan has", () => {
  expect(planFeatures("basic")).toEqual([
    "1,000 runs a month",
    "No AI steps",
    "Google Sheets checked every 5 minutes",
  ]);
  expect(planFeatures("ai-own-key")).toEqual([
    "5,000 runs a month",
    "AI steps, with your own key",
    "Google Sheets checked every minute",
  ]);
});

test("writes a payment as people in India do", () => {
  const texts = (amountPaise: number) =>
    paymentTexts(
      {
        source: "by-hand",
        plan: "ai-own-key",
        amountPaise,
        paidAt: new Date("2026-12-20T20:00:00Z"),
        startsAt: new Date("2026-12-20T08:30:00Z"),
        endsAt: new Date("2027-01-20T08:30:00Z"),
      },
      "Asia/Kolkata",
    );
  expect(texts(200_000)).toEqual({
    amount: "₹2,000",
    title: "AI, own key, 20 December 2026 to 20 January 2027",
    paid: "Paid by hand on 21 December 2026",
  });
  expect(texts(12_345_650).amount).toBe("₹1,23,456.50");
});
