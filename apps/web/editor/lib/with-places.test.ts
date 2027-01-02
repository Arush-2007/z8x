import type { WorkflowDraft } from "@z8x/core/contracts";
import { expect, it } from "vitest";
import { withPlaces } from "./with-places";

const draft = (layout: WorkflowDraft["layout"]): WorkflowDraft => ({
  inputs: [],
  steps: ["a", "b", "c"].map((id) => ({
    id,
    name: id,
    type: "format-text",
    version: 1,
    connectionId: null,
    settings: {},
  })),
  lines: [
    { from: "a", to: "b", branch: null },
    { from: "b", to: "c", branch: null },
  ],
  layout,
});

it("gives steps without a place a tidy one, below the others", () => {
  expect(withPlaces(draft(undefined)).layout).toEqual({
    a: { x: 0, y: 0 },
    b: { x: 180, y: 0 },
    c: { x: 360, y: 0 },
  });
  expect(withPlaces(draft({ a: { x: 40, y: 100 } })).layout).toEqual({
    a: { x: 40, y: 100 },
    b: { x: 40, y: 420 },
    c: { x: 220, y: 420 },
  });
});

it("changes no draft in which every step has a place", () => {
  const place = { x: 1, y: 2 };
  const whole = draft({ a: place, b: place, c: place });
  expect(withPlaces(whole)).toBe(whole);
});
