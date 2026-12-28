import type {
  JsonObject,
  WorkflowDraft,
  WorkflowStep,
} from "@z8x/core/contracts";
import { describeNodes } from "@z8x/core/node-format";
import { nodes } from "@z8x/nodes";
import { describe, expect, test } from "vitest";
import { newRow, openForm } from "../form";
import {
  followColumns,
  type IsRenamed,
  tableSettingsOf,
  withNewNames,
} from "./follow-columns";

const descriptions = describeNodes(nodes);
const nodeOf = ({ type }: Pick<WorkflowStep, "type">) => {
  const node = descriptions.find((each) => each.type === type);
  if (!node) throw new Error(`There is no ${type}`);
  return node;
};

const seenWith = (...columns: string[]) => ({
  spreadsheet: "Leads 2026",
  tab: "Leads",
  columns,
  connectionId: "asha",
});
const before = seenWith("Name", "Phone no.", "Status");
const now = seenWith("Name", "Mobile", "Status");
const condition = { column: "phone no.", operator: "equals", compareTo: "98" };

const aStep = (
  id: string,
  type: string,
  settings: JsonObject = {},
): WorkflowStep => ({
  id,
  name: id.toUpperCase(),
  type,
  version: 1,
  connectionId: null,
  settings,
});
const onTab = (seen: JsonObject, more: JsonObject = {}) => ({
  spreadsheetId: "leads",
  sheetId: "0",
  seen,
  ...more,
});

/** Saves the first step with what its tab is like now. */
function save(
  steps: WorkflowStep[],
  {
    seen = now,
    isRenamed = () => true,
    ...draft
  }: Partial<WorkflowDraft> & {
    seen?: JsonObject;
    isRenamed?: IsRenamed;
  } = {},
) {
  const [first, ...others] = steps;
  if (!first) throw new Error("It needs a step");
  const saved = { ...first, settings: { ...first.settings, seen } };
  return followColumns(
    { inputs: [], lines: [], ...draft, steps: [saved, ...others] },
    first,
    nodeOf,
    isRenamed,
  );
}
const settingsIn = (draft: WorkflowDraft | null, id: string) =>
  draft?.steps.find((step) => step.id === id)?.settings;

test("only a node with a spreadsheet has these settings", () => {
  expect(tableSettingsOf(nodeOf({ type: "google-sheets-add" }).input)).toEqual({
    file: "spreadsheetId",
    tab: "sheetId",
    seen: "seen",
  });
  expect(tableSettingsOf(nodeOf({ type: "ai" }).input)).toBeNull();
});

describe("the open panel", () => {
  const renames = new Map([["Phone no.", "Mobile"]]);
  const formOf = (type: string, settings: JsonObject) =>
    openForm(nodeOf({ type }).input, onTab(before, settings), () => undefined);

  test("moves a value, a condition and a chosen column to the new name", () => {
    const update = "google-sheets-update";
    const { values } = withNewNames(
      nodeOf({ type: update }).input,
      formOf(update, {
        conditions: [condition],
        values: { "Phone no.": "98", Name: "Asha" },
      }),
      renames,
    );
    expect(values.values).toMatchObject([
      { name: "Mobile", value: "98" },
      { name: "Name", value: "Asha" },
    ]);
    expect(values.conditions).toMatchObject([
      { form: { values: { column: "Mobile", compareTo: "98" } } },
    ]);

    const trigger = "google-sheets-trigger";
    const watched = withNewNames(
      nodeOf({ type: trigger }).input,
      formOf(trigger, { on: "changed", columns: ["Phone no.", "Status"] }),
      renames,
    );
    expect(JSON.stringify(watched.values.columns)).toContain('"Mobile"');
    expect(JSON.stringify(watched.values.columns)).not.toContain("Phone no.");
  });

  test("never writes over what is filled in already", () => {
    const { input } = nodeOf({ type: "google-sheets-add" });
    const form = {
      hidden: {},
      values: { values: [newRow("Phone no.", "98"), newRow("Mobile", "99")] },
    };
    expect(withNewNames(input, form, renames).values.values).toMatchObject([
      { name: "Phone no.", value: "98" },
      { name: "Mobile", value: "99" },
    ]);
  });
});

describe("the rest of the workflow", () => {
  const find = aStep(
    "find",
    "google-sheets-find",
    onTab(before, { conditions: [condition] }),
  );

  test("every reference to the column gets the new name", () => {
    const text = aStep("text", "format-text", {
      text: "Call @<find.row.Phone no.>@, @<find.row.Name>@, @<other.row.Phone no.>@",
    });
    const deep = aStep("deep", "code", {
      code: "",
      values: { all: ["@<find.row.Phone no.>@", 2] },
    });
    const draft = save([find, text, deep], {
      runName: { stepId: "find", path: "row.Phone no." },
    } as Partial<WorkflowDraft>);
    expect(settingsIn(draft, "text")).toEqual({
      text: "Call @<find.row.Mobile>@, @<find.row.Name>@, @<other.row.Phone no.>@",
    });
    expect(settingsIn(draft, "deep")).toMatchObject({
      values: { all: ["@<find.row.Mobile>@", 2] },
    });
    expect(draft?.runName).toMatchObject({
      stepId: "find",
      path: "row.Mobile",
    });
  });

  test("other steps with the same tab follow, and no others", () => {
    const update = aStep(
      "update",
      "google-sheets-update",
      onTab(before, {
        conditions: [condition],
        values: { "Phone no.": "@<find.row.Phone no.>@", Status: "New" },
      }),
    );
    const elsewhere = aStep("elsewhere", "google-sheets-update", {
      ...update.settings,
      sheetId: "7",
    });
    // Its panel was opened after the column was renamed.
    const knows = aStep("knows", "google-sheets-read", onTab(now));
    const draft = save([find, update, elsewhere, knows]);
    expect(settingsIn(draft, "update")).toEqual(
      onTab(now, {
        conditions: [{ ...condition, column: "Mobile" }],
        values: { Mobile: "@<find.row.Mobile>@", Status: "New" },
      }),
    );
    expect(settingsIn(draft, "elsewhere")).toEqual({
      ...elsewhere.settings,
      values: { "Phone no.": "@<find.row.Mobile>@", Status: "New" },
    });
    expect(settingsIn(draft, "knows")).toBe(knows.settings);
  });

  test("the rules of a Format Sheet step follow, also inside a formula", () => {
    const rules: JsonObject[] = [
      { rows: "matching", conditions: [condition], columns: ["Phone no."] },
      { rows: "formula", formula: '[phone no.]="[Phone no.]"&[Name]' },
    ];
    const format = aStep(
      "format",
      "google-sheets-format",
      onTab(before, { rules }),
    );
    expect(settingsIn(save([find, format]), "format")).toEqual(
      onTab(now, {
        rules: [
          {
            rows: "matching",
            conditions: [{ ...condition, column: "Mobile" }],
            columns: ["Mobile"],
          },
          { rows: "formula", formula: '[Mobile]="[Phone no.]"&[Name]' },
        ],
      }),
    );
    // A formula cannot name this one, so the old name stays and is reported.
    const odd = seenWith("Name", "Phone [home]", "Status");
    expect(
      settingsIn(save([find, format], { seen: odd }), "format"),
    ).toMatchObject({
      rules: [{ columns: ["Phone [home]"] }, { rows: "formula" }],
    });
  });

  test("a column that took the place of another gives its name to nothing", () => {
    const update = aStep(
      "update",
      "google-sheets-update",
      onTab(before, { values: { "Phone no.": "@<find.row.Phone no.>@" } }),
    );
    const draft = save([find, update], { isRenamed: () => false });
    // It knows the new columns, so it says itself that one is missing.
    expect(settingsIn(draft, "update")).toEqual({
      ...update.settings,
      seen: now,
    });
  });

  test("a step stays as it is when nobody was asked about its columns", () => {
    const read = aStep(
      "read",
      "google-sheets-read",
      onTab(seenWith("Name", "Telephone", "Status")),
    );
    const isRenamed: IsRenamed = (was) => (was === "Phone no." ? true : null);
    const text = aStep("text", "format-text", {
      text: "@<find.row.Phone no.>@ @<read.row.Telephone>@",
    });
    const draft = save([find, read, text], { isRenamed });
    expect(settingsIn(draft, "read")).toBe(read.settings);
    expect(settingsIn(draft, "text")).toEqual({
      text: "@<find.row.Mobile>@ @<read.row.Telephone>@",
    });
  });

  test("a new column reaches the other steps without changing a value", () => {
    const read = aStep("read", "google-sheets-read", onTab(before));
    const seen = seenWith("Name", "Phone no.", "Status", "City");
    const draft = save([find, read], { seen });
    expect(settingsIn(draft, "read")).toEqual(onTab(seen));
  });

  test("nothing changes when nothing did, or when it is not certain", () => {
    const text = aStep("text", "format-text", {
      text: "@<find.row.Phone no.>@",
    });
    expect(save([find, text], { seen: before })).toBeNull();
    // A column was taken out, so nobody knows which one is which.
    expect(save([find, text], { seen: seenWith("Name", "Mobile") })).toBeNull();
    // A reference cannot hold this name.
    const odd = seenWith("Name", "Phone <home>", "Status");
    expect(save([find, text], { seen: odd })).toBeNull();
  });
});
