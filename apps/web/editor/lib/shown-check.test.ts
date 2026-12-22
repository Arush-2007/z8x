import type { DraftProblem } from "@z8x/core/references";
import { describe, expect, it } from "vitest";
import type { EditorCheck } from "../check";
import { stopsRunning, withCheck } from "./shown-check";

const problem = (stepId: string | null, message = "wrong"): DraftProblem => ({
  kind: "setting",
  stepId,
  setting: null,
  message,
});
const check = (
  problems: DraftProblem[],
  branches: EditorCheck["branches"] = {},
): EditorCheck => ({ problems, branches, needsEvent: null });

describe("withCheck", () => {
  it("sorts the problems by step", () => {
    const first = problem("a", "one");
    const second = problem("a", "two");
    const shown = withCheck(null, check([first, problem(null), second]));
    expect(shown.problemsOf).toEqual({ a: [first, second] });
    expect(shown.problems).toHaveLength(3);
  });

  it("keeps the objects of steps that did not change", () => {
    const ways = () => [{ id: "true", name: "True" }];
    const before = withCheck(
      null,
      check([problem("a"), problem("b")], { a: ways(), b: ways() }),
    );
    const after = withCheck(
      before,
      check([problem("a"), problem("b", "other")], {
        a: ways(),
        b: [{ id: "true", name: "Yes" }],
      }),
    );
    expect(after.problemsOf.a).toBe(before.problemsOf.a);
    expect(after.branches.a).toBe(before.branches.a);
    expect(after.problemsOf.b).toEqual([problem("b", "other")]);
    expect(after.branches.b).toEqual([{ id: "true", name: "Yes" }]);
  });

  it("keeps the branches of a step that the save did not hold yet", () => {
    const added = [{ id: "true", name: "True" }];
    const before = withCheck(null, check([], { new: added }));
    expect(withCheck(before, check([])).branches.new).toBe(added);
  });
});

it("a step that never runs is only a warning", () => {
  expect(stopsRunning({ ...problem("a"), kind: "never-runs" })).toBe(false);
  expect(stopsRunning(problem("a"))).toBe(true);
});
