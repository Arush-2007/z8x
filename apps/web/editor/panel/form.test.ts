import type { Json, JsonObject } from "@z8x/core/contracts";
import { type DescribedSchema, describeNodes } from "@z8x/core/node-format";
import { nodes } from "@z8x/nodes";
import { describe, expect, test } from "vitest";
import {
  asAsked,
  type Form,
  inMode,
  isSameItem,
  type JsonValue,
  type ListItem,
  newRow,
  openForm,
  placesOf,
  problemsInForm,
  type Setting,
  saveForm,
  settingsOf,
  shownSettings,
  sortProblems,
  withText,
} from "./form";

const steps = [
  { id: "id-1", name: "ORDER_1" },
  { id: "id-2", name: "FORM_1" },
];
const nameOf = (id: string) => steps.find((step) => step.id === id)?.name;
const idOf = (name: string) => steps.find((step) => step.name === name)?.id;

const descriptions = describeNodes(nodes);
/** A folder lists its newest version first. */
function newestOf(type: string) {
  const node = descriptions.find((each) => each.type === type);
  if (!node) throw new Error(`There is no ${type}`);
  return node;
}
const inputOf = (type: string): DescribedSchema => newestOf(type).input;

const open = (schema: DescribedSchema, settings: JsonObject = {}) =>
  openForm(schema, settings, nameOf);
const save = (schema: DescribedSchema, form: Form) =>
  saveForm(schema, form, idOf);

const tab = {
  spreadsheetId: "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789",
  sheetId: "0",
};
const condition = {
  column: "Phone no.",
  operator: "equals",
  compareTo: "@<id-1.phone>@",
  ignoreCase: false,
  asNumbers: true,
  ignoreCharacters: "",
};

const fullSettings: Record<string, JsonObject> = {
  ai: { model: "better", role: "", prompt: "Thank @<id-1.name>@" },
  approval: { question: "Send it?", text: "Hi @<id-1.name>@", days: 2 },
  calculator: {
    formula: "price * 1.18",
    values: { price: "@<id-1.body.price>@", fixed: 2 },
  },
  code: {
    code: "return input.rows.length;",
    values: { rows: ["a", { b: "@<id-1.x>@" }], on: true },
  },
  "combine-items": {
    line: "- @<id-1.name>@",
    separator: "",
    before: "a",
    after: "",
  },
  condition: {
    value: "@<id-1.body>@",
    operator: "equals",
    compareTo: "unpaid",
    ignoreCase: true,
    asNumbers: false,
    ignoreCharacters: "- ",
  },
  "format-text": {
    values: [
      {
        id: "value-1",
        name: "PHONE",
        text: "Hi @<id-2.responses.Phone no.>@",
        letters: "upper",
        keep: "everything",
        leaveOut: ["spaces", "underscores", "other"],
        otherCharacters: "()",
        mustBe: "letters-digits",
        ifUnfit: "stop",
        find: "Hi",
        replaceWith: "",
        most: 20,
        ifEmpty: "Nobody",
      },
    ],
  },
  "http-request": {
    method: "POST",
    url: "https://example.com/@<id-1.id>@",
    body: { name: "@<id-2.name>@", amount: 5 },
    timeoutSeconds: 60,
    query: { page: "1" },
    headers: { "X-Shop": "@<id-1.shop>@" },
    numberFields: ["amount", "items.0.price"],
    goOnIfFailed: true,
  },
  remember: { key: "@<id-1.id>@" },
  "schedule-trigger": { cron: "0 9 * * 1", timeZone: "Asia/Kolkata" },
  "separate-items": { list: "@<id-1.orders>@" },
  "split-into-runs": {},
  switch: {
    cases: [
      {
        id: "case-1",
        name: "Paid",
        value: "@<id-1.state>@",
        operator: "equals",
        compareTo: "paid",
        ignoreCase: false,
        asNumbers: true,
        ignoreCharacters: "",
      },
    ],
  },
  wait: {
    mode: "until",
    date: "@<id-1.date>@ 09:30",
    timeZone: "Asia/Dubai",
  },
  "webhook-trigger": { checkSignature: true },
  "gmail-send": {
    to: ["asha@example.com", "hr@example.com"],
    subject: "New: @<id-1.title>@",
    body: "Hi,\n@<id-1.link>@",
  },
  "google-form": {},
  "google-sheets-add": {
    ...tab,
    position: "under-group",
    conditions: [condition],
    emptyRowAbove: true,
    values: { "Phone no.": "@<id-1.phone>@" },
    numbering: [{ column: "Status", first: "1800" }],
  },
  "google-sheets-delete": {
    ...tab,
    conditions: [condition],
    ifSeveral: "all",
    closeGap: true,
  },
  "google-sheets-find": {
    ...tab,
    conditions: [condition],
    take: "highest",
    highestIn: "Status",
  },
  "google-sheets-format": {
    ...tab,
    rules: [
      {
        name: "Paid",
        rows: "matching",
        conditions: [{ ...condition, compareTo: "0987" }],
        columns: ["Status"],
        background: "#FCE8B2",
        textColour: "",
        bold: true,
        italic: false,
        strikethrough: false,
      },
      {
        name: "",
        rows: "formula",
        formula: "[Total] - [Paid] <= 0",
        columns: [],
        background: "#B7E1CD",
        textColour: "#22252B",
        bold: false,
        italic: false,
        strikethrough: true,
      },
    ],
    numberFormats: [
      { columns: ["Total", "Paid"], showAs: "rupees" },
      { columns: ["Reading"], showAs: "unit", unit: "km" },
    ],
  },
  "google-sheets-read": tab,
  "google-sheets-trigger": {
    ...tab,
    on: "changed",
    columns: ["Status", "Phone no."],
  },
  "google-sheets-update": {
    ...tab,
    rowNumber: "7",
    conditions: [condition],
    ifSeveral: "first",
    values: { Status: "Called by @<id-2.name>@" },
  },
  "manual-trigger": {},
};

test.each([...new Set(descriptions.map(({ type }) => type))])(
  "%s: what was saved is found again",
  (type) => {
    const settings = fullSettings[type];
    if (!settings) throw new Error(`Add settings for ${type}`);
    const input = inputOf(type);
    const form = open(input, settings);
    // A row also keeps what was saved, which nobody sees.
    const shown = JSON.stringify(form, (key, value) =>
      key === "saved" ? undefined : value,
    );
    expect(shown).not.toMatch(/@<id-/);
    expect(problemsInForm(input, form)).toEqual([]);
    expect(save(input, form)).toEqual(settings);
    const node = nodes.find(type, newestOf(type).version);
    expect(node?.input.safeParse(settings).success).toBe(true);
  },
);

describe("a new step", () => {
  test("starts with the defaults, or with the first option", () => {
    const { values } = open(inputOf("condition"));
    expect(values).toMatchObject({
      value: "",
      operator: "equals",
      ignoreCase: false,
    });
    expect(open(inputOf("http-request")).values).toMatchObject({
      method: "GET",
      timeoutSeconds: "30",
    });
    expect(open(inputOf("combine-items")).values.separator).toBe("\n");
  });

  test("starts with as many items as a list needs, each with its own id", () => {
    const input = inputOf("switch");
    const [cases] = settingsOf(input);
    const form = open(input);
    const [first] = form.values.cases as ListItem[];
    expect(form.values.cases).toHaveLength(1);
    expect(first?.form.hidden.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(cases?.field.kind).toBe("list");
  });
});

test("a message stays while its item of a list is the same", () => {
  const input = inputOf("gmail-send");
  const before = open(input, { to: ["a@", "b@"], subject: "s", body: "b" });
  const [first, second] = before.values.to as ListItem[];
  const withTo = (to: (ListItem | undefined)[]) =>
    ({ ...before, values: { ...before.values, to } }) as Form;
  const after = withTo([first && { ...first }, second]);
  expect(isSameItem(before, after, "to.0")).toBe(false);
  expect(isSameItem(before, after, "to.1")).toBe(true);
  expect(isSameItem(before, withTo([second]), "to.0")).toBe(false);
  expect(isSameItem(before, before, "to.2")).toBe(false);
  expect(isSameItem(before, before, "subject")).toBe(false);
});

describe("settings that are not shown", () => {
  const input = inputOf("http-request");

  test("are left out when saving", () => {
    const form = open(input, fullSettings["http-request"]);
    form.values.method = "GET";
    expect(shownSettings(input, form).map(({ name }) => name)).not.toContain(
      "body",
    );
    const saved = save(input, form);
    expect(saved).not.toHaveProperty("body");
    expect(saved).not.toHaveProperty("numberFields");
    expect(saved).toHaveProperty("headers");
  });

  test("hide the ones that depend on them", () => {
    const field = { kind: "text" } as const;
    const chain: DescribedSchema = {
      properties: {
        a: { field },
        b: { field: { ...field, showWhen: { setting: "a", values: ["1"] } } },
        c: { field: { ...field, showWhen: { setting: "b", values: ["1"] } } },
      },
    };
    const shown = (settings: JsonObject) =>
      shownSettings(chain, open(chain, settings)).map(({ name }) => name);
    expect(shown({ a: "1", b: "1" })).toEqual(["a", "b", "c"]);
    expect(shown({ a: "2", b: "1" })).toEqual(["a"]);
  });

  test("are asked for as the other answers need it", () => {
    const { compareTo } = inputOf("condition").properties ?? {};
    const value = {
      name: "compareTo",
      schema: compareTo,
      field: compareTo?.field,
    } as Setting;
    const asked = (operator: string) =>
      asAsked(value, { values: { operator }, hidden: {} }).field;
    expect(asked("equals")).toMatchObject({
      kind: "text",
      placeholder: "A value or a field",
    });
    expect(asked("has_word")).toMatchObject({
      kind: "words",
      placeholder: "Type an option",
    });
    expect(asked("after")).toMatchObject({
      kind: "date",
      placeholder: "DD/MM/YYYY",
    });
  });

  test("need at least one option, or a date that can be read", () => {
    const input = inputOf("condition");
    const problemsOf = (operator: string, compareTo: string) =>
      problemsInForm(input, open(input, { value: "a", operator, compareTo }));
    expect(problemsOf("has_word", " , ")).toEqual([
      { setting: "compareTo", message: "Add at least one option." },
    ]);
    expect(problemsOf("before", "soon")).toEqual([
      {
        setting: "compareTo",
        message: "Enter a valid date, such as 24/12/2026.",
      },
    ]);
    for (const [operator, compareTo] of [
      ["has_word", "intern"],
      ["before", "in 3 days"],
      ["after", "@<step.day>@"],
      ["equals", ""],
    ] as const) {
      expect(problemsOf(operator, compareTo)).toEqual([]);
    }
  });

  test("a setting that has no field at all is kept", () => {
    expect(save(input, open(input, { method: "GET", old: 1 }))).toMatchObject({
      old: 1,
    });
  });
});

describe("a body of any JSON", () => {
  const input = inputOf("http-request");
  const bodyOf = (body: JsonObject | string | string[]) =>
    open(input, { method: "POST", body });

  test("is shown as fields, or as text when fields cannot hold it", () => {
    expect(open(input).values.body).toMatchObject({ mode: "fields" });
    expect(bodyOf({ a: "1" }).values.body).toMatchObject({ mode: "fields" });
    expect(bodyOf("{}").values.body).toMatchObject({
      mode: "text",
      isData: false,
    });
    expect(bodyOf(["@<id-1.a>@"]).values.body).toMatchObject({
      mode: "text",
      isData: true,
      text: '[\n  "@<ORDER_1.a>@"\n]',
    });
  });

  test("lists and objects stay data, so that values in them stay safe", () => {
    const body = { rows: [{ name: "@<id-1.name>@" }] };
    const form = bodyOf(body);
    expect(save(input, form).body).toEqual(body);
    (form.values.body as JsonValue).text = "{";
    expect(problemsInForm(input, form)).toEqual([
      { setting: "body", message: "This is not correct JSON." },
    ]);
  });
});

describe("showing a body in the other way", () => {
  const input = inputOf("http-request");
  const bodyOf = (body: Json) => {
    const form = open(input, { method: "POST", body });
    return { form, body: form.values.body as JsonValue };
  };
  const savedIn = (body: Json, mode: JsonValue["mode"]) => {
    const { form, body: shown } = bodyOf(body);
    const next = inMode(shown, mode);
    return (
      next &&
      save(input, { ...form, values: { ...form.values, body: next } }).body
    );
  };

  test("saves the same", () => {
    const flat = { amount: 5, none: null, who: "@<id-1.a b>@", yes: true };
    expect(savedIn(flat, "text")).toEqual(flat);
    expect(savedIn(JSON.stringify(flat), "fields")).toEqual(flat);
    const { body } = bodyOf(flat);
    const text = inMode(body, "text");
    expect(text && inMode(text, "fields")?.rows).toMatchObject(
      body.rows.map(({ name, value }) => ({ name, value })),
    );
  });

  test("is refused when something would be lost", () => {
    const bodies: Json[] = [{ a: { b: 1 } }, [1], {}, "Hi @<id-1.a>@", "{}"];
    for (const body of bodies) {
      expect(savedIn(body, "fields"), JSON.stringify(body)).toBeNull();
    }
    const { body } = bodyOf({ a: "1" });
    expect(inMode({ ...body, rows: [newRow("", "1")] }, "text")).toBeNull();
  });

  test("never rounds a number", () => {
    const long = '{"id": 12345678901234567890}';
    expect(savedIn(long, "fields")).toBeNull();
    const exact =
      '{"a": 0.30000000000000004, "b": 1.0, "c": -1e5, "d": "12345678901234567890"}';
    expect(savedIn(exact, "fields")).toEqual(JSON.parse(exact));
    const { form, body } = bodyOf([1]);
    form.values.body = withText(body, "[12345678901234567890]");
    expect(problemsInForm(input, form)).toMatchObject([{ setting: "body" }]);
  });

  test("a text that was cleared may hold anything", () => {
    const { form, body } = bodyOf({ rows: [1] });
    const cleared = withText(body, "");
    expect(inMode(cleared, "fields")).toMatchObject({ mode: "fields" });
    form.values.body = withText(cleared, "plain");
    expect(problemsInForm(input, form)).toEqual([]);
    expect(save(input, form).body).toBe("plain");
  });
});

test("what nobody changed is saved as it was", () => {
  const bodies: Json[] = [
    null,
    {},
    [],
    { a: null, b: false, c: 0 },
    { a: [null] },
  ];
  for (const body of bodies) {
    const settings = { method: "POST", url: "https://a.example", body };
    const input = inputOf("http-request");
    expect(save(input, open(input, settings)).body).toEqual(body);
  }
  const values = { none: null, list: [null], n: 3 };
  const input = inputOf("code");
  expect(save(input, open(input, { code: "return 1", values })).values).toEqual(
    values,
  );
});

describe("names and values", () => {
  const input = inputOf("http-request");
  const withHeaders = (...rows: [name: string, value: string][]) => {
    const form = open(input);
    form.values.headers = rows.map(([name, value]) => newRow(name, value));
    return form;
  };

  test("empty lines are left out", () => {
    const form = withHeaders([" A ", "1"], ["", " "]);
    expect(problemsInForm(input, form)).toEqual([]);
    expect(save(input, form).headers).toEqual({ A: "1" });
  });

  test("a line that saving would lose is a problem", () => {
    const form = withHeaders(["A", "1"], ["A ", "2"], ["", "3"]);
    expect(problemsInForm(input, form)).toEqual([
      { setting: "headers", message: "Give each value a name." },
      { setting: "headers", message: "Two of them have the name “A”." },
    ]);
  });
});

test("a number that holds a reference stays a text, and an empty one is left out", () => {
  const input = inputOf("http-request");
  const form = open(input);
  const saved = (typed: string) => {
    form.values.timeoutSeconds = typed;
    return save(input, form).timeoutSeconds;
  };
  expect(saved(" 45 ")).toBe(45);
  expect(saved("@<ORDER_1.wait>@")).toBe("@<id-1.wait>@");
  expect(saved("soon")).toBe("soon");
  expect(saved("")).toBeUndefined();
});

test("each message goes under its field, and none is lost", () => {
  const input = inputOf("switch");
  const form = open(input, fullSettings.switch);
  const sorted = sortProblems(
    [
      { setting: "cases", message: "a" },
      { setting: "cases.0.value", message: "b" },
      { setting: "cases.0.value", message: "b" },
      { setting: "cases.0.id", message: "c" },
      { setting: "gone.x", message: "d" },
      { setting: null, message: "e" },
    ],
    placesOf(input, form),
  );
  expect(Object.fromEntries(sorted)).toEqual({
    cases: ["a", "c"],
    "cases.0.value": ["b"],
    null: ["d", "e"],
  });
});
