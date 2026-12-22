import type { WorkflowDraft } from "@z8x/core/contracts";
import { expect, it } from "vitest";
import { fingerprint } from "./fingerprint";

const draftOf = (settings: Record<string, string>): WorkflowDraft => ({
  inputs: [],
  steps: [
    { id: "a", name: "A", type: "t", version: 1, connectionId: null, settings },
  ],
  lines: [],
});

it("does not depend on the order of the keys", () => {
  expect(fingerprint(draftOf({ x: "1", y: "2" }))).toBe(
    fingerprint(draftOf({ y: "2", x: "1" })),
  );
});

it("tells drafts apart that differ in one letter or in their order", () => {
  const all = ["ab", "ba", "aa", "ab "].map((x) => fingerprint(draftOf({ x })));
  expect(new Set(all).size).toBe(4);
});
