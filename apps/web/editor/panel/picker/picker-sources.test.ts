import type { WorkflowStep } from "@z8x/core/contracts";
import type { NodeDescription } from "@z8x/core/node-format";
import { describe, expect, test } from "vitest";
import {
  fieldNamed,
  filterSources,
  type PickerSource,
  pickerSources,
} from "./picker-sources";

const earlier = (
  id: string,
  name: string,
  output: NodeDescription["output"],
  nodeName = "Google Form Trigger",
) => ({
  step: { id, name, settings: {} } as unknown as WorkflowStep,
  node: { name: nodeName, icon: "circle", output } as NodeDescription,
});

const form = earlier("s1", "GOOGLE_FORM_1", {
  properties: {
    formId: { title: "Form ID" },
    responses: { title: "All responses (raw)" },
  },
});

describe("pickerSources", () => {
  test("offers what a node promises, in the order the steps run", () => {
    const second = earlier(
      "s2",
      "SEND_1",
      { properties: { status: { title: "Status code" } } },
      "SEND_1",
    );
    const sources = pickerSources([form, second], {});
    expect(sources).toMatchObject([
      {
        key: "s1",
        label: "GOOGLE_FORM_1",
        sublabel: "Google Form Trigger",
        note: "Run the workflow once to see all fields.",
      },
      { key: "s2", label: "SEND_1", sublabel: undefined },
    ]);
    expect(sources[0]?.fields).toEqual([
      {
        label: "Form ID",
        path: "GOOGLE_FORM_1.formId",
        example: "",
        blocked: null,
      },
      {
        label: "All responses (raw)",
        path: "GOOGLE_FORM_1.responses",
        example: "",
        blocked: null,
      },
    ]);
  });

  test("offers the name of each item of a list", () => {
    const text = earlier("s1", "TEXT_1", {
      properties: { values: { title: "Values", namesFrom: "values.name" } },
    });
    const values = [{ name: "S. No. " }, { name: "" }, {}, { name: "BILL" }];
    const step = { ...text.step, settings: { values } } as WorkflowStep;
    const [source] = pickerSources([{ ...text, step }], {});
    expect(source?.fields.map(({ path }) => path)).toEqual([
      "TEXT_1.values",
      "TEXT_1.values.S. No.",
      "TEXT_1.values.BILL",
    ]);
  });

  test("offers the names that a step's own settings hold, before any run", () => {
    const sheet = earlier("s1", "FIND_1", {
      properties: {
        rowNumber: { title: "Row number" },
        row: { title: "Row", namesFrom: "seen.columns" },
      },
    });
    const fields = (settings: object, given = {}) => {
      const step = { ...sheet.step, settings } as WorkflowStep;
      const [source] = pickerSources([{ ...sheet, step }], given);
      return source?.fields.map(({ path, example }) => `${path} ${example}`);
    };
    expect(fields({})).toEqual(["FIND_1.rowNumber ", "FIND_1.row "]);
    const seen = { columns: ["Name", "Phone no."] };
    expect(fields({ seen })).toEqual([
      "FIND_1.rowNumber ",
      "FIND_1.row ",
      "FIND_1.row.Name ",
      "FIND_1.row.Phone no. ",
    ]);
    // What a run gave has an example, and is not there twice.
    const ran = {
      s1: {
        isTooLarge: false,
        fields: [{ path: "row.Name", name: "Name", example: "Asha" }],
      },
    };
    expect(fields({ seen }, ran)).toEqual([
      "FIND_1.rowNumber ",
      "FIND_1.row ",
      "FIND_1.row.Name Asha",
      "FIND_1.row.Phone no. ",
    ]);
  });

  test("adds what the step really gave, below the field that holds it", () => {
    const [source] = pickerSources([form], {
      s1: {
        isTooLarge: false,
        fields: [
          { path: "responses", name: "responses", example: "{…}" },
          { path: "responses.Phone no.", name: "Phone no.", example: "98" },
          { path: "responses.<b>", name: "<b>", example: "1" },
          { path: "formId", name: "formId", example: "form-1" },
          { path: "extra", name: "extra", example: "x" },
        ],
      },
    });
    expect(
      source?.fields.map(({ label, example }) => [label, example]),
    ).toEqual([
      ["Form ID", "form-1"],
      ["All responses (raw)", "{…}"],
      ["Phone no.", "98"],
      ["<b>", "1"],
      ["extra", "x"],
    ]);
    expect(source?.fields[2]?.path).toBe("GOOGLE_FORM_1.responses.Phone no.");
    expect(source?.fields[3]?.blocked).toMatch("cannot be used");
    expect(source?.note).toBeNull();
  });

  test("says that an output was too large, and nothing while it reads", () => {
    const tooLarge = { s1: { fields: [], isTooLarge: true } };
    expect(pickerSources([form], tooLarge)[0]?.note).toMatch("too large");
    expect(pickerSources([form], undefined)[0]?.note).toBeNull();
  });

  test("leaves out a step that gives nothing", () => {
    const manual = earlier("s0", "MANUAL_TRIGGER_1", { properties: {} });
    expect(pickerSources([manual, form], {})).toHaveLength(1);
  });
});

describe("filterSources", () => {
  const source = (label: string, paths: string[]): PickerSource => ({
    key: label,
    label,
    node: {} as NodeDescription,
    note: null,
    fields: paths.map((path) => ({
      label: path,
      path,
      example: "",
      blocked: null,
    })),
  });
  const sources = [
    source("OG_Sheets", ["OG_Sheets.Job No", "OG_Sheets.tsc"]),
    source("OG_Trigger", ["OG_Trigger.output"]),
    source("Backlog_Sync", ["Backlog_Sync.output"]),
    source("FORM_1", ["FORM_1.responses.नाम"]),
  ];
  const labelsOf = (query: string) =>
    filterSources(sources, query).map(({ label }) => label);
  const pathsOf = (query: string) =>
    filterSources(sources, query).flatMap(({ fields }) =>
      fields.map(({ path }) => path),
    );

  test("returns everything for an empty query", () => {
    expect(filterSources(sources, "")).toBe(sources);
  });

  test("narrows to the steps that a beginning can still become", () => {
    expect(labelsOf("OG")).toEqual(["OG_Sheets", "OG_Trigger"]);
    expect(labelsOf("OG_S")).toEqual(["OG_Sheets"]);
    // In the middle of `Backlog_Sync`.
    expect(labelsOf("log")).toEqual([]);
  });

  test("ignores case and separators", () => {
    expect(labelsOf("ogs")).toEqual(["OG_Sheets"]);
    expect(labelsOf("og_sheets")).toEqual(["OG_Sheets"]);
  });

  test("narrows the fields by what comes after the dot", () => {
    expect(pathsOf("og_sheets.j")).toEqual(["OG_Sheets.Job No"]);
    // A query cannot hold a space, so it must be found without one.
    expect(pathsOf("og_sheets.jobn")).toEqual(["OG_Sheets.Job No"]);
    expect(pathsOf("form_1.responses.ना")).toEqual(["FORM_1.responses.नाम"]);
    expect(pathsOf("form_1.responses.क")).toEqual([]);
  });
});

test("a name finds the same name first, and then one that holds it", () => {
  const field = (label: string, blocked: string | null = null) => ({
    label,
    path: `S.${label}`,
    example: "",
    blocked,
  });
  const sources = [
    {
      fields: [field("Sender first name"), field("कुल"), field("<Total>", "no")],
    },
    { fields: [field("Name"), field("फ़ोन")] },
  ] as PickerSource[];
  const found = (name: string) => fieldNamed(sources, name)?.label;
  expect(found("NAME")).toBe("Name");
  expect(found("first_name")).toBe("Sender first name");
  expect(found("फ़ोन")).toBe("फ़ोन");
  expect(found("Total")).toBeUndefined();
  expect(found("--")).toBeUndefined();
});
