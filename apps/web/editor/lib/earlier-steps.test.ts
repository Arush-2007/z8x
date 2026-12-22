import type { WorkflowDraft } from "@z8x/core/contracts";
import { expect, test } from "vitest";
import { earlierSteps } from "./earlier-steps";

const draft = (ids: string, ...lines: string[]): WorkflowDraft => ({
  inputs: [],
  steps: [...ids].map((id) => ({
    id,
    name: id,
    type: "code",
    version: 1,
    connectionId: null,
    settings: {},
  })),
  lines: lines.map(([from = "", to = ""]) => ({ from, to, branch: null })),
});
const before = (id: string, of: WorkflowDraft) =>
  earlierSteps(of, id)
    .map((step) => step.id)
    .join("");

test("it lists the steps before one, in the order they run", () => {
  const diamond = draft("edcba", "ab", "ac", "bd", "cd", "de");
  expect(before("e", diamond)).toBe("acbd");
  expect(before("c", diamond)).toBe("a");
  expect(before("a", diamond)).toBe("");
});

test("a step beside or behind is not among them", () => {
  expect(before("b", draft("abcd", "ab", "ac", "bd"))).toBe("a");
});

test("a loop does not hang", () => {
  expect(before("c", draft("abc", "ab", "ba", "bc"))).toBe("ab");
});
