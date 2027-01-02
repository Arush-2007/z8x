import type { JsonObject } from "@z8x/core/contracts";
import { describeNodes } from "@z8x/core/node-format";
import { nodes } from "@z8x/nodes";
import { expect, test } from "vitest";
import { openForm, shownSettings } from "../form";
import { columnsToChoose, missingIn } from "./missing-columns";
import { tableSettingsOf } from "./table-settings";

const input = describeNodes(nodes).find(
  ({ type }) => type === "google-sheets",
)?.input;
const table = input && tableSettingsOf(input);
if (!input || !table) throw new Error("There is no Google Sheets node");

const look = (columns: string[] | null, settings: JsonObject) => {
  const form = openForm(
    input,
    {
      ...settings,
      [table.seen]: { spreadsheet: "Leads", tab: "Leads", columns },
    },
    () => undefined,
  );
  const now = columnsToChoose(input, form);
  const missing = missingIn(shownSettings(input, form), form, {
    columns: now,
    headingRow: 9,
  });
  return { now, missing };
};

test("names each column that is gone once, wherever it is set", () => {
  const condition = { column: "Status", operator: "equals", compareTo: "New" };
  expect(
    look(["Name", "Phone"], {
      action: "add",
      position: "under-group",
      groupConditions: [condition, { ...condition, column: "phone" }],
      ifThere: "skip",
      matchBy: "Mobile",
      serialNumbers: [{ column: "Status", start: "1" }, { column: "" }],
    }).missing.sort(),
  ).toEqual([
    "Column “Mobile” not found in row 9",
    "Column “Status” not found in row 9",
  ]);
});

test("says nothing about a setting that is not in use", () => {
  expect(
    look(["Name"], { action: "add", ifThere: "add", matchBy: "Mobile" })
      .missing,
  ).toEqual([]);
});

test("says nothing until the columns are read, or when there are none", () => {
  const settings = { action: "add", ifThere: "skip", matchBy: "Mobile" };
  expect(look(null, settings)).toEqual({ now: null, missing: [] });
  expect(look([], settings)).toEqual({ now: [], missing: [] });
});
