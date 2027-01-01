import type { JsonObject } from "@z8x/core/contracts";
import { type DescribedSchema, describeNodes } from "@z8x/core/node-format";
import { nodes } from "@z8x/nodes";
import { describe, expect, test } from "vitest";
import { warnsOf } from "./conditions";
import { followingNumbers } from "./following-numbers";
import { openForm, shownSettings } from "./form";
import { columnsBeside, withCreated } from "./sheet/columns-beside";
import { cardInWords, exampleOf, itemInWords } from "./summary";

const input = describeNodes(nodes).find(
  ({ type }) => type === "google-sheets",
)?.input;
if (!input) throw new Error("There is no Google Sheets node");
const open = (settings: JsonObject, schema: DescribedSchema = input) =>
  openForm(schema, settings, () => undefined);
const is = (column: string, compareTo: string, operator = "equals") => ({
  column,
  operator,
  compareTo,
});

describe("a line of Options", () => {
  const words = (card: string, settings: JsonObject) => {
    const form = open({ action: "add", ...settings });
    const inCard = shownSettings(input, form).filter(
      ({ field }) => field.card === card,
    );
    return cardInWords(inCard, form, []);
  };

  test("says what is set in its card", () => {
    expect(words("Duplicates", {})).toBe("Always add");
    expect(words("Duplicates", { ifThere: "skip", matchBy: "Phone" })).toBe(
      "Skip · Phone",
    );
    expect(words("Number the row", {})).toBe("Off");
    expect(
      words("Number the row", {
        serialNumbers: [{ column: "ID" }, { column: "No." }],
      }),
    ).toBe("ID, No.");
  });

  test("says the first condition, and how many more there are", () => {
    const group = (...groupConditions: JsonObject[]) =>
      words("Under group", { position: "under-group", groupConditions });
    expect(group(is("", ""))).toBe("Add a condition");
    expect(group(is("Status", "New"))).toBe("Status equals New");
    expect(group(is("Phone", "@<FORM_1.Mobile>@"), is("City", "Pune"))).toBe(
      "Phone equals Mobile + 1 more",
    );
    expect(group(is("Status", "left over", "is_empty"))).toBe(
      "Status is empty",
    );
  });
});

describe("a format", () => {
  const itemOf = (list: string, settings: JsonObject) => {
    const schema = input.properties?.[list]?.items ?? {};
    const form = open(settings, schema);
    return { ...itemInWords(schema, form, []), ...exampleOf(schema, form) };
  };

  test("of a column shows an example of its type", () => {
    expect(
      itemOf("columnFormats", {
        column: "Distance",
        type: "unit",
        numbersAs: "decimal",
        unit: "km",
        bold: true,
        underline: true,
        strikethrough: true,
        textColour: "#174EA6",
        background: "not a colour",
      }),
    ).toEqual({
      title: "Distance",
      about: "Unit",
      text: "169.50 km",
      style: {
        fontWeight: 700,
        textDecorationLine: "underline line-through",
        color: "#174EA6",
      },
    });
    const other = { type: "currency", amountsAs: "other", symbol: "€" };
    expect(itemOf("columnFormats", other)).toMatchObject({
      title: "Choose a column",
      text: "€ 12,500.00",
    });
  });

  test("of a row says which rows, and which columns", () => {
    expect(itemOf("rowFormats", { rows: "heading" })).toMatchObject({
      title: "Heading row",
      about: "Every column",
    });
    expect(
      itemOf("rowFormats", { rows: "every", columns: ["Name", "City"] }),
    ).toMatchObject({ title: "Every row", about: "Name, City" });
    expect(
      itemOf("rowFormats", {
        rows: "matching",
        conditions: [is("Status", "New")],
      }),
    ).toMatchObject({ title: "Status equals New", about: "Rows that match" });
  });
});

describe("new rows below every match", () => {
  const warning = (
    conditions: JsonObject[],
    values: JsonObject,
    insertAfter = "every",
  ) => {
    const form = open({
      action: "add",
      position: "under-group",
      groupConditions: conditions,
      insertAfter,
      values,
    });
    const setting = shownSettings(input, form).find(
      ({ name }) => name === "groupConditions",
    );
    if (!setting) throw new Error("It is not shown");
    return warnsOf(setting, { form });
  };
  const phone = "@<FORM_1.Phone>@";

  test("double when they match too", () => {
    const written = { status: "New", Phone: phone };
    expect(warning([is("Status", "New")], written)).toMatch(/doubles/);
    expect(warning([is("Status", "New"), is("Phone", phone)], written)).toMatch(
      /doubles/,
    );
    expect(warning([is("City", "", "is_empty")], written)).toMatch(/doubles/);
  });

  test("do not when one condition does not hold, or nobody can know", () => {
    const written = { Status: "New", Phone: phone };
    expect(warning([is("Status", "Old")], written)).toBeNull();
    expect(
      warning([is("Status", "New"), is("City", "Pune")], written),
    ).toBeNull();
    expect(warning([is("Phone", "98")], written)).toBeNull();
    expect(warning([is("Status", "New", "before")], written)).toBeNull();
    expect(warning([is("", "")], written)).toBeNull();
    expect(warning([is("Status", "New")], written, "last")).toBeNull();
  });
});

test("a first number keeps its zeros", () => {
  expect(followingNumbers("0009")).toEqual(["0010", "0011"]);
  expect(followingNumbers(" 1001 ")).toEqual(["1002", "1003"]);
  expect(followingNumbers("A1")).toEqual([]);
});

describe("the columns that a step fills in", () => {
  const about = (settings: JsonObject) => {
    const form = open(settings);
    const settingsNow = shownSettings(input, form);
    const field = settingsNow.find(({ name }) => name === "values")?.field;
    if (field?.kind !== "sheet-columns") throw new Error("It is not shown");
    return columnsBeside(field, { settings: settingsNow, form });
  };

  test("leave out what is numbered, and hold what is created", () => {
    const settings = {
      serialNumbers: [{ column: "ID" }, { column: "" }],
      newColumns: ["City", "name"],
    };
    const { someOnly, numbered, created } = about({
      action: "add",
      ...settings,
    });
    expect(someOnly).toBeNull();
    expect(numbered).toEqual(["ID"]);
    expect(withCreated(["Name", "ID"], created)).toEqual([
      "Name",
      "ID",
      "City",
    ]);
    expect(about({ action: "update", ...settings })).toMatchObject({
      someOnly: { title: "Columns to update" },
      numbered: [],
      created: null,
    });
  });
});
