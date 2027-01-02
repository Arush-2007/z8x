import { limits } from "@z8x/core/limits";
import { expect, test } from "vitest";

test("the privacy policy names the times that the code keeps to", () => {
  // Customers have read these in `privacy-page.tsx`. Whoever changes one changes
  // the policy and its date too, and tells the customers.
  expect({
    messagesOfAStoppedWorkflow: limits.daysEventsAreKept,
    monthsAfterTheOneOfTheRun: limits.monthsRunsAreKept,
    historyInDays: limits.daysHistoryIsKept,
  }).toEqual({
    messagesOfAStoppedWorkflow: 30,
    monthsAfterTheOneOfTheRun: 1,
    historyInDays: 365,
  });
});
