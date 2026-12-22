import { expect, test } from "vitest";
import { publishedWorkflow } from "../contracts";
import { arrivingItems, planRun, reachedAnEnd } from "./plan";
import { retryDelay } from "./time";

const workflow = (ids: string[], lines: [string, string, string?][]) =>
  publishedWorkflow.parse({
    inputs: [],
    steps: ids.map((id) => ({
      id,
      name: id,
      type: "any",
      version: 1,
      settings: {},
    })),
    lines: lines.map(([from, to, branch = null]) => ({ from, to, branch })),
    usedBy: {},
  });
const order = (...args: Parameters<typeof planRun>) =>
  planRun(...args).map(({ step }) => step.id);

test("each step comes after everything that leads into it", () => {
  const document = workflow(
    ["join", "b", "a", "start"],
    [
      ["start", "a"],
      ["start", "join"],
      ["a", "b"],
      ["b", "join"],
    ],
  );
  expect(order(document, "start")).toEqual(["start", "a", "b", "join"]);
});

test("a run has only the steps that its own trigger leads to", () => {
  const document = workflow(
    ["form", "timer", "both", "only-timer"],
    [
      ["form", "both"],
      ["timer", "both"],
      ["timer", "only-timer"],
    ],
  );
  const plan = planRun(document, "form");
  expect(plan.map(({ step }) => step.id)).toEqual(["form", "both"]);
  // It does not wait for the trigger that did not start it.
  expect(plan[1]?.incoming).toEqual([{ from: "form", branch: null }]);
});

test("a loop is refused instead of leaving steps out", () => {
  const document = workflow(
    ["start", "a", "b"],
    [
      ["start", "a"],
      ["a", "b"],
      ["b", "a"],
    ],
  );
  expect(() => planRun(document, "start")).toThrow("loop");
});

test("items follow the line of their branch, and the same line counts once", () => {
  const document = workflow(
    ["start", "sort", "yes"],
    [
      ["start", "sort"],
      ["sort", "yes", "true"],
      ["sort", "yes", "true"],
    ],
  );
  const [, sort, yes] = planRun(document, "start");
  if (!sort || !yes) throw new Error("A step is missing");
  const output = {
    items: [{}, {}, {}],
    origins: [[], [], []],
    branches: ["true", "false", "true"],
  };
  expect(arrivingItems(yes, new Map([["sort", output]]))).toEqual([
    ["sort", 0],
    ["sort", 2],
  ]);
  // The item that left by “false” was filtered out. It did not get through.
  expect(reachedAnEnd(sort, output)).toBe(false);
  expect(reachedAnEnd(yes, output)).toBe(true);
  expect(reachedAnEnd(yes, { ...output, origins: [] })).toBe(false);
});

test("retries wait longer each time, and never less than the app asked", () => {
  const near = (ms: number, expected: number) => {
    expect(ms).toBeGreaterThanOrEqual(expected * 0.8);
    expect(ms).toBeLessThanOrEqual(expected * 1.2);
  };
  near(retryDelay(1, 2_000), 2_000);
  near(retryDelay(2, 2_000), 10_000);
  near(retryDelay(9, 2_000), 300_000);
  expect(retryDelay(1, 2_000, 60_000)).toBe(60_000);
  near(retryDelay(1, 2_000, Number.NaN), 2_000);
});
