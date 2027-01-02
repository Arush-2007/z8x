import type { JsonObject, WorkflowStep } from "@z8x/core/contracts";
import {
  describeNodes,
  type Field,
  type NodeDescription,
} from "@z8x/core/node-format";
import { nodes } from "@z8x/nodes";
import { describe, expect, test } from "vitest";
import { fieldsIn } from "./given-fields";
import {
  filterSources,
  goneIn,
  isMissing,
  isSameName,
  type PickerSource,
  pickerSources,
  singleFields,
  stepAndField,
} from "./picker-sources";

const earlier = (
  id: string,
  name: string,
  output: NodeDescription["output"],
  nodeName = "Google Form Trigger",
) => ({
  step: { id, name, settings: {} } as unknown as WorkflowStep,
  node: {
    name: nodeName,
    icon: "circle",
    input: {},
    output,
  } as unknown as NodeDescription,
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

  test("offers the results of Calculate by their names, and no row number", () => {
    const node = describeNodes(nodes).find(
      ({ type }) => type === "google-sheets",
    );
    if (!node) throw new Error("There is no node for sheets");
    const settings = {
      action: "calculate",
      seen: { columns: ["VEHICLE NUMBER", "TOTAL AMOUNT"] },
      calculations: [
        { how: "total", column: "TOTAL AMOUNT" },
        { how: "largest", column: "TOTAL AMOUNT" },
        // Not chosen yet.
        { how: "total", column: "" },
      ],
      eachOf: "VEHICLE NUMBER",
    };
    const { step } = earlier("s1", "CALCULATE_1", {});
    const names = (more: JsonObject = {}, given = {}) =>
      pickerSources(
        [{ node, step: { ...step, settings: { ...settings, ...more } } }],
        given,
      )
        .flatMap(singleFields)
        .map(({ label }) => label);
    const results = [
      "VEHICLE NUMBER",
      "Total of TOTAL AMOUNT",
      "Largest of TOTAL AMOUNT",
      "Number of rows",
    ];
    expect(names()).toEqual(results);
    expect(names({ eachOf: "" })).toEqual(results.slice(1));
    const ran = [
      { path: "rowNumber", name: "rowNumber", example: "" },
      { path: "result", name: "result", example: "calculated" },
      { path: "row.Number of rows", name: "Number of rows", example: "2" },
    ];
    expect(names({}, { s1: { isTooLarge: false, fields: ran } })).toEqual(
      results,
    );
    const ofRow = [
      "Row number",
      "VEHICLE NUMBER",
      "TOTAL AMOUNT",
      "What happened",
    ];
    expect(names({ action: "find" })).toEqual(ofRow);
    // A new step has no action saved. Its panel opens with the first one.
    const unsaved = { ...step, settings: {} };
    const [source] = pickerSources([{ node, step: unsaved }], {});
    expect(source?.title).toBe("Add Row");
    expect(source?.fields.map(({ label }) => label)).toEqual([
      "Row number",
      "Row",
      "What happened",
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

describe("isMissing", () => {
  const ran = {
    s1: {
      isTooLarge: false,
      fields: [
        { path: "responses", name: "responses", example: "{…}" },
        { path: "responses.list", name: "list", example: "[…]" },
        { path: "responses.list.0", name: "0", example: "a" },
      ],
    },
  };
  const isMissingAfter = (
    given: Parameters<typeof pickerSources>[1],
    path: string,
  ) => isMissing(path, pickerSources([form], given));

  test("a step that is gone, and a field that it never gives", () => {
    expect(isMissingAfter({}, "GONE_1.formId")).toBe(true);
    expect(isMissingAfter({}, "GOOGLE_FORM_1.unknown")).toBe(true);
    expect(isMissingAfter({}, "GOOGLE_FORM_1.formId")).toBe(false);
    expect(isMissingAfter({}, "GOOGLE_FORM_1")).toBe(false);
  });

  test("a field inside another one is only known after a run", () => {
    const inner = "GOOGLE_FORM_1.responses.Phone";
    expect(isMissingAfter({}, inner)).toBe(false);
    expect(
      isMissingAfter({ s1: { fields: [], isTooLarge: true } }, inner),
    ).toBe(false);
    expect(isMissingAfter(ran, inner)).toBe(true);
  });

  test("every entry of a list is there when the first one is", () => {
    expect(isMissingAfter(ran, "GOOGLE_FORM_1.responses.list.4")).toBe(false);
  });

  test("nothing is missing that the list of fields leaves out", () => {
    const wide = Object.fromEntries(
      Array.from({ length: 400 }, (_, n) => [`q${n}`, n]),
    );
    const after = (item: JsonObject, path: string) =>
      isMissingAfter(
        { s1: { ...fieldsIn([item]), isTooLarge: false } },
        `GOOGLE_FORM_1.${path}`,
      );
    // Nested too deep, and only there.
    const deep = { responses: { a: { b: { c: { d: { e: { f: 1 } } } } } } };
    expect(after(deep, "responses.a.b.c.d.e.f")).toBe(false);
    expect(after(deep, "responses.a.b.x")).toBe(true);
    // Past the last field that is listed, also for what the node promises.
    expect(after({ responses: wide }, "responses.q399")).toBe(false);
    expect(after({ extra: wide, responses: { a: 1 } }, "responses.a")).toBe(
      false,
    );
    expect(after(wide, "q399")).toBe(false);
    // Only the second entry has it.
    const list: JsonObject = {
      responses: { list: [{ a: 1 }, { a: 1, b: 2 }] },
    };
    expect(after(list, "responses.list.1.b")).toBe(false);
    expect(after(list, "responses.list.0.b")).toBe(true);
    // The list had no entry yet.
    expect(after({ responses: { list: [] } }, "responses.list.0.a")).toBe(
      false,
    );
  });

  test("the workflow's own inputs are not listed, so they are never missing", () => {
    expect(isMissingAfter(ran, "inputs.city")).toBe(false);
  });
});

test("a chip says the step and the last name of the path", () => {
  const sources = pickerSources([form], {});
  expect(stepAndField("GOOGLE_FORM_1.formId", sources)).toEqual({
    step: "GOOGLE_FORM_1",
    field: "Form ID",
  });
  expect(stepAndField("GOOGLE_FORM_1.responses.a.City", sources)).toEqual({
    step: "GOOGLE_FORM_1",
    field: "City",
  });
  const gone = "0b6e5f0a-9d0c-4a51-8a55-3f4d5a6b7c8d";
  expect(stepAndField(`${gone}.total`, sources)).toEqual({
    step: "Missing step",
    field: "total",
  });
});

describe("the questions of a form", () => {
  const node = describeNodes(nodes).find(({ type }) => type === "google-form");
  if (!node) throw new Error("There is no trigger for forms");
  const questions: JsonObject[] = [
    { id: "1a", title: "Name" },
    { id: "2b", title: "Phone no." },
    { id: "3c", title: "City", isGone: true },
  ];
  const { step } = earlier("s1", "FORM_1", {});
  const sources = (given = {}, seen: JsonObject | null = { questions }) =>
    pickerSources(
      [{ node, step: { ...step, settings: seen ? { seen } : {} } }],
      given,
    );
  const ran = {
    s1: {
      isTooLarge: false,
      fields: [
        { path: "answers", name: "answers", example: "{…}" },
        { path: "answers.1a", name: "1a", example: "Asha" },
        { path: "answers.3c", name: "3c", example: "Pune" },
        { path: "answers.2b", name: "2b", example: "[…]" },
        { path: "answers.2b.0", name: "0", example: "98" },
        { path: "questions", name: "questions", example: "[…]" },
        { path: "questions.0.id", name: "id", example: "1a" },
      ],
    },
  };
  const answersIn = ([source]: PickerSource[]) =>
    source?.fields
      .filter(({ path }) => path.startsWith("FORM_1.answers."))
      .map(({ label, example }) => [label, example]);

  test("are offered by their titles, before any answer", () => {
    expect(answersIn(sources())).toEqual([
      ["Name", ""],
      ["Phone no.", ""],
    ]);
    expect(stepAndField("FORM_1.answers.2b", sources())).toMatchObject({
      field: "Phone no.",
    });
  });

  test("have what was answered, and no id or deleted question is there", () => {
    expect(answersIn(sources(ran))).toEqual([
      ["Name", "Asha"],
      ["Phone no.", "[…]"],
      ["0", "98"],
    ]);
    const paths = sources(ran)[0]?.fields.map(({ path }) => path);
    expect(paths?.filter((path) => path.includes("questions"))).toEqual([]);
  });

  test("are found by what people read", () => {
    const found = (query: string) =>
      filterSources(sources(), query).flatMap(({ fields }) =>
        fields.map(({ label }) => label),
      );
    expect(found("form_1.answers.ph")).toEqual(["Phone no."]);
    expect(found("form_1.answers.2b")).toEqual(["Phone no."]);
    expect(found("form_1.answers.city")).toEqual([]);
  });

  test("that were deleted are missing, and the field that uses one says so", () => {
    expect(isMissing("FORM_1.answers.3c", sources())).toBe(true);
    expect(isMissing("FORM_1.answers.9z", sources())).toBe(true);
    expect(isMissing("FORM_1.answers.1a", sources())).toBe(false);
    // Nobody has chosen a form yet, so nothing is known.
    expect(isMissing("FORM_1.answers.1a", sources({}, null))).toBe(false);
    expect(goneIn("Hi @<FORM_1.answers.3c>@", sources())).toEqual([
      "“City” no longer exists in FORM_1. Choose another field.",
    ]);
    expect(goneIn("Hi @<FORM_1.answers.1a>@", sources())).toEqual([]);
  });
});

describe("filterSources", () => {
  const source = (label: string, paths: string[]): PickerSource => ({
    key: label,
    label,
    title: label,
    node: {} as NodeDescription,
    isComplete: false,
    note: null,
    gone: [],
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

test("names are the same without their capitals, spaces and signs", () => {
  expect(isSameName("PHONE no.", "phone_no")).toBe(true);
  expect(isSameName("फ़ोन", "फ़ोन ")).toBe(true);
  expect(isSameName("Name", "First name")).toBe(false);
  expect(isSameName("--", "")).toBe(false);
});

test("what stands around other fields, or cannot be picked, is no single field", () => {
  const field = (path: string, blocked: string | null = null) => ({
    label: path,
    path,
    example: "",
    blocked,
  });
  const source = {
    fields: [
      field("S.row"),
      field("S.row.Name"),
      field("S.row.a>b", "no"),
      field("S.rowNumber"),
    ],
  } as PickerSource;
  expect(singleFields(source).map(({ path }) => path)).toEqual([
    "S.row.Name",
    "S.rowNumber",
  ]);
});

test("a step is called what it does, if its panel has that in the title", () => {
  const { step, node } = earlier("s1", "READ", {
    properties: { row: { title: "Row" } },
  });
  const action: Field = {
    kind: "choice",
    look: "title",
    names: { find: "Find Rows" },
  };
  const [source] = pickerSources(
    [
      {
        step: { ...step, settings: { action: "find" } },
        node: {
          ...node,
          input: {
            properties: { action: { field: action } },
          } as unknown as NodeDescription["input"],
        },
      },
    ],
    undefined,
  );
  expect(source).toMatchObject({ title: "Find Rows", sublabel: "Find Rows" });
});
