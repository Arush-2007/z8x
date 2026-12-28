import { describeNodes } from "@z8x/core/node-format";
import { nodes } from "@z8x/nodes";
import { describe, expect, test } from "vitest";
import { type Form, type FormProblem, openForm } from "../form";
import { isSettled } from "./table-problems";

const inputOf = (type: string) => {
  const node = describeNodes(nodes).find((each) => each.type === type);
  if (!node) throw new Error(`There is no ${type}`);
  return node.input;
};
const input = inputOf("google-sheets-update");
const formWith = (columns: string[] | null, more = {}): Form =>
  openForm(
    input,
    {
      spreadsheetId: "leads",
      sheetId: "0",
      seen: { spreadsheet: "Leads", tab: "Leads", columns, connectionId: "a" },
      conditions: [
        { column: "Phone", operator: "equals", compareTo: "" },
        { column: "", operator: "equals", compareTo: "x" },
      ],
      values: { Status: "New" },
      ...more,
    },
    () => undefined,
  );
const at = (setting: string | null, kind?: FormProblem["kind"]) => ({
  setting,
  kind,
  message: "Something is wrong",
});
const settled = (
  problem: FormProblem,
  before: string[] | null,
  now: string[] | null,
) => isSettled(input, problem, formWith(before), formWith(now));

describe("after a look at the tab, a message", () => {
  const missing = ["conditions.0.column", "values.Status"];

  test.each(missing)(
    "about the column at %s goes once it is there",
    (place) => {
      const found = ["Name", "phone", "Status"];
      expect(settled(at(place), ["Name"], found)).toBe(true);
      expect(settled(at(place), ["Name"], ["Name", "City"])).toBe(false);
      // It said that nobody had read them.
      expect(settled(at(place), null, ["Name"])).toBe(true);
    },
  );

  test("about anything else stays", () => {
    for (const problem of [
      at("conditions.0.compareTo"),
      // Nothing is chosen there.
      at("conditions.1.column"),
      at("conditions"),
      at("values"),
      at("sheetId"),
      at(null),
      at("values.Status", "reference"),
      at("conditions.0.column", "reference"),
    ]) {
      expect(settled(problem, null, ["Phone", "Status"])).toBe(false);
    }
  });

  test("about the tab goes with another tab, and a question with its answer", () => {
    const [before, now] = [
      formWith(["Phone"]),
      formWith(null, { sheetId: "7" }),
    ];
    expect(isSettled(input, at("sheetId"), before, now)).toBe(true);
    expect(isSettled(input, at("spreadsheetId"), before, now)).toBe(false);
    expect(isSettled(input, at("sheetId", "question"), before, before)).toBe(
      true,
    );
  });

  test("in a list of columns is about its own one", () => {
    const trigger = inputOf("google-sheets-trigger");
    const formOf = (columns: string[]) =>
      openForm(
        trigger,
        {
          spreadsheetId: "leads",
          sheetId: "0",
          seen: { spreadsheet: "", tab: "", columns, connectionId: "" },
          on: "changed",
          columns: ["Name", "City"],
        },
        () => undefined,
      );
    const [before, now] = [formOf(["Name"]), formOf(["Name", "City"])];
    expect(isSettled(trigger, at("columns.1"), before, now)).toBe(true);
    expect(isSettled(trigger, at("columns.1"), before, before)).toBe(false);
  });
});
