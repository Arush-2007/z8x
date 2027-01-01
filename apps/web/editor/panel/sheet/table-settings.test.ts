import { describeNodes } from "@z8x/core/node-format";
import { nodes } from "@z8x/nodes";
import { expect, test } from "vitest";
import { tableSettingsOf } from "./table-settings";

const descriptions = describeNodes(nodes);
const inputOf = (type: string) => {
  const node = descriptions.find((each) => each.type === type);
  if (!node) throw new Error(`There is no ${type}`);
  return node.input;
};

test("only a node with a spreadsheet has these settings", () => {
  expect(tableSettingsOf(inputOf("google-sheets"))).toEqual({
    file: "spreadsheetId",
    tab: "sheetId",
    headingRow: "headingRow",
    seen: "seen",
  });
  expect(tableSettingsOf(inputOf("ai"))).toBeNull();
});
