import { expect, test } from "vitest";
import type { Json } from "../contracts/json";
import type { OwnChange } from "../contracts/trigger-store";
import { depthOfStart, sameJson } from "./own-changes";

const changed = (place: string, value: Json) => ({
  resource: "sheet:1",
  place,
  value,
});

function depth(
  changes: ReturnType<typeof changed>[],
  recent: OwnChange[],
): number | null {
  return depthOfStart(
    "me",
    changes,
    Map.groupBy(recent, ({ place }) => place),
  );
}

const made = (workflowId: string, place: string, value: Json, depth = 0) => ({
  workflowId,
  place,
  value,
  depth,
});

const row = [changed("B2", "paid"), changed("C2", 500)];

test("a workflow is not started by a row that only it changed", () => {
  const recent = [made("me", "B2", "paid"), made("me", "C2", 500)];
  expect(depth(row, recent)).toBeNull();
});

test("it starts one round deeper when only some cells are its own", () => {
  expect(depth(row, [made("me", "B2", "paid", 1)])).toBe(2);
});

test("it starts one round deeper after another workflow's change", () => {
  const recent = [made("other", "B2", "paid"), made("other", "C2", 500, 2)];
  expect(depth(row, recent)).toBe(3);
});

test("a person's change starts at the beginning", () => {
  expect(depth(row, [])).toBe(0);
  // The workflow wrote something else there, and a person changed it.
  expect(depth(row, [made("me", "B2", "unpaid", 2)])).toBe(0);
});

test("an empty list of changes always starts it", () => {
  expect(depth([], [made("me", "B2", "paid")])).toBe(0);
});

test("values are the same whatever the order of their keys", () => {
  expect(sameJson({ a: 1, b: [null, "x"] }, { b: [null, "x"], a: 1 })).toBe(
    true,
  );
  expect(sameJson({ a: 1 }, { b: 1 })).toBe(false);
  expect(sameJson({ a: null }, { b: null })).toBe(false);
  expect(sameJson([1, 2], [1])).toBe(false);
  expect(sameJson([null], [])).toBe(false);
  expect(sameJson({}, [])).toBe(false);
  expect(sameJson(1, "1")).toBe(false);
});
