import { expect, it } from "vitest";
import { findSteps } from "./find-steps";

const steps = [
  { name: "Sum amounts", kind: "Code" },
  { name: "Write total", kind: "Update row" },
  { name: "Record it", kind: "Total of a column" },
  { name: "New total", kind: "Add row" },
];
const found = (search: string) =>
  findSteps(steps, search).map(({ name }) => name);

it("finds steps by all words of their name or kind, names first", () => {
  expect(found("TOTAL")).toEqual(["Write total", "New total", "Record it"]);
  expect(found("row total")).toEqual(["Write total", "New total"]);
  expect(found("new_total")).toEqual(["New total"]);
  expect(found("invoice")).toEqual([]);
});

it("lists every step in its order while nothing is typed", () => {
  expect(found("  ")).toEqual(steps.map(({ name }) => name));
});
