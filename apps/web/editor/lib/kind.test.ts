import { describeNodes } from "@z8x/core/node-format";
import { nodes } from "@z8x/nodes";
import { expect, it } from "vitest";
import { actionsOf, inListOrder, kindOf } from "./kind";

const described = describeNodes(nodes);
const named = (type: string) => {
  const node = described.find((one) => one.type === type);
  if (!node) throw new Error(`no node ${type}`);
  return node;
};

it("names what a step does, where its node does several things", () => {
  const sheets = named("google-sheets");
  expect(kindOf(sheets, { action: "find" })).toBe("Find Rows");
  // Nothing is chosen yet, so the panel starts with the first one.
  expect(kindOf(sheets, {})).toBe(actionsOf(sheets)?.names[0]?.[1]);
  expect(kindOf(named("code"), {})).toBe("Code");
});

it("lists the nodes that do the most first, and the others by name", () => {
  const names = inListOrder(described.filter(({ start }) => !start)).map(
    ({ name }) => name,
  );
  expect(names[0]).toBe("Google Sheets");
  expect(names.slice(1)).toEqual(
    names.slice(1).toSorted((a, b) => a.localeCompare(b)),
  );
});
