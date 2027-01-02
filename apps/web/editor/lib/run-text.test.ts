import { expect, it } from "vitest";
import { runText } from "./run-text";

type Run = Parameters<typeof runText>[0];
type Step = Run["steps"][number];

const step = (name: string, state: Step["state"], over: Partial<Step> = {}) =>
  ({ id: name, name, state, error: null, ...over }) as Step;
const run = (status: Run["status"], over: Partial<Run> = {}): Run =>
  ({
    name: "Order 12",
    status,
    steps: [step("START", "success"), step("RECORD_ORDER", "loading")],
    note: null,
    isStopping: false,
    needsSignIn: false,
    question: null,
    duration: null,
    ...over,
  }) as Run;

it("says where a run is", () => {
  expect(runText(run("running"))).toEqual({
    look: "running",
    title: "Order 12 is running",
    text: "Now at “RECORD ORDER”",
  });
  expect(runText(run("running", { isStopping: true })).text).toContain("stops");
});

it("says where and why a run stopped", () => {
  const failed = step("RECORD_ORDER", "error", { error: "No tab “Orders”." });
  expect(
    runText(run("failed", { steps: [step("START", "success"), failed] })),
  ).toEqual({
    look: "failed",
    title: "Order 12 stopped at “RECORD ORDER”",
    text: "No tab “Orders”.",
    step: failed,
  });
});

it("says what a paused run needs", () => {
  const steps = [step("SEND", "error", { error: "401" })];
  expect(runText(run("paused", { steps, needsSignIn: true }))).toMatchObject({
    look: "warning",
    title: "Order 12 is paused at “SEND”",
    text: expect.stringContaining("login has expired"),
  });
});

it("asks for an answer, and tells what else a run waits for", () => {
  const steps = [step("ASK", "waiting")];
  const asks = run("waiting", { steps, question: "/approvals/1" });
  expect(runText(asks).text).toBe("It goes on when somebody answers.");
  const waits = run("waiting", { steps, note: "It goes on at 10:00." });
  expect(runText(waits).text).toBe("It goes on at 10:00.");
});

it("names the step whose items failed in a run that is done", () => {
  const steps = [
    step("SEND", "success", { hasFailedItems: true, error: "1 of 3 failed" }),
  ];
  expect(runText(run("done_with_errors", { steps }))).toMatchObject({
    look: "warning",
    title: "Order 12 is done, with errors at “SEND”",
    text: "1 of 3 failed",
  });
  expect(runText(run("succeeded", { duration: "2 s" })).text).toBe(
    "It took 2 s.",
  );
});
