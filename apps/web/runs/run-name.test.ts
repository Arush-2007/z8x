import { expect, test } from "vitest";
import { addressOf, addressOfRun, wayBack } from "./run-address";
import { runName } from "./run-name";

const createdAt = new Date("2026-12-23T11:35:00Z");
const run = {
  workflowName: "New jobs",
  ownName: null,
  createdAt,
  startedAt: null,
  timeZone: "Asia/Kolkata",
};

test("a run has the name of its workflow and its own", () => {
  expect(runName({ ...run, ownName: "2004" })).toBe("New jobs_2004");
  expect(runName({ ...run, ownName: "#12" })).toBe("New jobs_#12");
});

test("without a name of its own, it shows when it started", () => {
  expect(runName(run)).toBe("New jobs_23 Dec, 17:05:00");
  const startedAt = new Date("2026-12-23T20:00:07Z");
  expect(runName({ ...run, startedAt })).toBe("New jobs_24 Dec, 01:30:07");
});

test("the way back has the filter and the page of the list", () => {
  const from = addressOf({ status: "failed", workflowId: "w 1" }, 3);
  const address = new URL(addressOfRun("r1", from), "https://z8x.test");
  expect(address.pathname).toBe("/executions/r1");
  expect(wayBack(address.searchParams.get("from")).from).toBe(from);
  expect(
    addressOfRun("r1", addressOf({ status: null, workflowId: null })),
  ).toBe("/executions/r1");
});

test("the way back leads nowhere else, whatever the address says", () => {
  for (const from of [
    undefined,
    ["/executions?page=2"],
    "https://evil.test",
    "//evil.test",
    "/executions.evil.test",
    "/executions/../login",
    "javascript:alert(1)",
  ]) {
    expect(wayBack(from).from).toBe("/executions");
  }
});
