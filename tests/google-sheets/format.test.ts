import type { Json } from "@z8x/core/contracts";
import {
  AnswerTooLargeError,
  NoAnswerError,
  PermanentError,
} from "@z8x/core/node-format";
import { checkSettings } from "@z8x/core/references";
import { beforeEach, describe, expect, test } from "vitest";
import { FakeGoogle } from "./fake-google";
import { act, nodeOf, runAs, SHEET } from "./setup";

const COLUMNS = ["JOB NO.", "NAME", "TOTAL AMOUNT", "PAID AMOUNT", "DISCOUNT"];
const GREEN = "#B7E1CD";
const YELLOW = "#FCE8B2";

const SET = { rowNumber: null, row: {}, result: "formatted" };
const AS_IS = { ...SET, result: "already formatted" };

let google: FakeGoogle;
beforeEach(() => {
  google = new FakeGoogle({
    [SHEET]: [
      { title: "Private", rows: [COLUMNS, ["1807", "Asha", "5000", "", ""]] },
      { sheetId: 77, title: "Government", rows: [COLUMNS] },
    ],
  });
});

const where = (column: string, operator: string, compareTo = "") => ({
  column,
  operator,
  compareTo,
});
const paidInPart = {
  rows: "matching",
  conditions: [
    where("TOTAL AMOUNT", "greater_than", "0"),
    where("paid amount", "greater_than", "0"),
  ],
  background: YELLOW,
};
const fullyPaid = {
  rows: "formula",
  formula:
    '=AND([TOTAL AMOUNT] > 0, [TOTAL AMOUNT] - [PAID AMOUNT] <= 0, "[NAME]" <> "")',
  background: GREEN,
  bold: true,
};
/** One that a person has made in Google Sheets. */
const byHand = (background = 1): Json => ({
  ranges: [{ endRowIndex: 5, endColumnIndex: 2 }],
  booleanRule: {
    condition: { type: "BLANK" },
    format: { backgroundColor: { red: background } },
  },
});

const format = (...settings: object[]) => act(google, "format", ...settings);
/** The same by another step. */
const formatAs = (stepId: string, ...settings: object[]) =>
  runAs(
    stepId,
    "google-sheets",
    google,
    ...settings.map((one) => ({ action: "format", ...one })),
  );
interface Kept {
  ranges: Record<string, number>[];
  booleanRule: {
    condition: { values?: { userEnteredValue: string }[] };
    format: object;
  };
}
const rulesOf = (sheetId = 0) =>
  google.tab(SHEET, sheetId).colourRules as unknown as Kept[];
const formulas = (sheetId = 0) =>
  rulesOf(sheetId).map(
    ({ booleanRule }) =>
      booleanRule.condition.values?.[0]?.userEnteredValue ?? "by hand",
  );

describe("the rules of a tab", () => {
  test("are written once, however often the step runs", async () => {
    const settings = { rowFormats: [paidInPart, fullyPaid] };
    const first = await format(settings, settings, settings);
    expect(first.data).toEqual(Array(3).fill(SET));
    expect(google.taken().sort()).toEqual(["format", "read", "rules"]);
    const kept = structuredClone(rulesOf());

    const again = await format(settings);
    expect(again.data).toEqual([AS_IS]);
    expect(google.taken().sort()).toEqual(["read", "rules"]);
    expect(rulesOf()).toEqual(kept);
    expect(rulesOf(77)).toEqual([]);
  });

  test("cover all rows below the names, and change only what is chosen", async () => {
    await format({ rowFormats: [fullyPaid] });
    expect(rulesOf()).toMatchObject([
      {
        ranges: [{ startRowIndex: 1, endColumnIndex: 5 }],
        booleanRule: { condition: { type: "CUSTOM_FORMULA" } },
      },
    ]);
    // A row that is added below the last one belongs to it at once.
    expect(rulesOf()[0]?.ranges[0]).not.toHaveProperty("endRowIndex");
    expect(rulesOf()[0]?.booleanRule.format).toHaveProperty("textFormat", {
      bold: true,
    });
    expect(formulas()).toEqual([
      expect.stringMatching(
        /^=AND\(N\("Set by Guideboard, step [0-9a-f]{8}"\)=0,/,
      ),
    ]);
  });

  test("with only a background say nothing about the text", async () => {
    await format({ rowFormats: [paidInPart] });
    expect(rulesOf()[0]?.booleanRule.format).toEqual({
      backgroundColor: expect.anything(),
    });
  });

  test("can be for some columns, for every row and for the names", async () => {
    await format({
      rowFormats: [
        { rows: "heading", bold: true },
        {
          rows: "every",
          columns: ["PAID AMOUNT", "JOB NO.", "discount"],
          textColour: "#FF0000",
        },
      ],
    });
    expect(rulesOf().map(({ ranges }) => ranges)).toEqual([
      [{ endRowIndex: 1, endColumnIndex: 5 }],
      [
        { startRowIndex: 1, endColumnIndex: 1 },
        {
          startRowIndex: 1,
          startColumnIndex: 3,
          endColumnIndex: 5,
        },
      ],
    ]);
    // It fits itself again, although Google leaves out every 0.
    const { data } = await format({
      rowFormats: [
        { rows: "heading", bold: true },
        {
          rows: "every",
          columns: ["JOB NO.", "DISCOUNT", "PAID AMOUNT"],
          textColour: "#ff0000",
        },
      ],
    });
    expect(data).toEqual([AS_IS]);
  });

  test("of a column stand below those of the rows, which are stronger", async () => {
    await format({
      columnFormats: [
        { column: "NAME", italic: true },
        { column: "DISCOUNT", type: "percent" },
      ],
      rowFormats: [paidInPart, fullyPaid],
    });
    expect(rulesOf().map(({ booleanRule }) => booleanRule.format)).toEqual([
      { backgroundColor: expect.anything() },
      { backgroundColor: expect.anything(), textFormat: { bold: true } },
      { textFormat: { italic: true } },
    ]);
    expect(rulesOf()[2]?.ranges).toEqual([
      { startRowIndex: 1, startColumnIndex: 1, endColumnIndex: 2 },
    ]);
  });

  test("begin below the heading row, wherever that is", async () => {
    const tab = google.tab(SHEET);
    tab.rows = [["Jobs of 2026"], [], ...tab.rows];
    tab.rowCount = 10;
    const settings = {
      headingRow: 3,
      rowFormats: [
        paidInPart,
        { rows: "heading", bold: true, underline: true },
        { rows: "every", columns: ["NAME"], capitals: true },
      ],
      columnFormats: [
        { column: "NAME", underline: true },
        { column: "DISCOUNT", type: "percent" },
      ],
    };
    const { data, changed } = await format(settings);
    expect(data).toEqual([SET]);
    expect(rulesOf().map(({ ranges }) => ranges[0])).toEqual([
      { startRowIndex: 3, endColumnIndex: 5 },
      { startRowIndex: 2, endRowIndex: 3, endColumnIndex: 5 },
    ]);
    expect(formulas()[0]).toContain("$C4");
    expect(changed).toEqual({ "0:4:1": "ASHA" });
    expect(looksOf(1)).toEqual([]);
    expect(looksOf(2).filter(({ underline }) => underline)).toHaveLength(5);
    for (const row of [3, 9]) {
      expect(looksOf(row)[1]).toEqual({ underline: true });
      expect(looksOf(row)[4]).toHaveProperty("numberFormat.type", "PERCENT");
    }
    expect((await format(settings)).data).toEqual([AS_IS]);
  });

  test("that a person made stay, below those of the step", async () => {
    google.tab(SHEET).colourRules = [byHand(1), byHand(0.5)];
    await format({ rowFormats: [paidInPart, fullyPaid] });
    expect(formulas().slice(2)).toEqual(["by hand", "by hand"]);
    // Somebody moves one above ours, and one of ours to the end.
    const [a, b, c, d] = google.tab(SHEET).colourRules as [
      Json,
      Json,
      Json,
      Json,
    ];
    google.tab(SHEET).colourRules = [c, a, d, b];
    await format({ rowFormats: [paidInPart] });
    expect(google.tab(SHEET).colourRules).toMatchObject([c, {}, d]);
    expect(formulas()[1]).toContain("$D2");
  });

  test("are taken out when the list is empty, also of an empty tab", async () => {
    google.tab(SHEET).colourRules = [byHand()];
    await format({ rowFormats: [paidInPart] });
    google.tab(SHEET).rows = [];
    const { data } = await format({});
    expect(data).toEqual([SET]);
    expect(formulas()).toEqual(["by hand"]);
  });

  test("are brought up to date after a change in the tab", async () => {
    const rowFormats = [paidInPart];
    const result = async () => (await format({ rowFormats })).data[0]?.result;
    await result();
    // A column was put in front, and Google moves only its own range.
    google.tab(SHEET).rows[0] = ["S.NO.", ...COLUMNS];
    expect(await result()).toBe("formatted");
    expect(formulas()[0]).toContain("$E2");
    // The tab has grown, and the rule with it.
    google.tab(SHEET).rowCount = 1200;
    expect(await result()).toBe("already formatted");
    // An end at the last row is as good as none, until the tab grows below it.
    const [range = {}] = rulesOf()[0]?.ranges ?? [];
    range.endRowIndex = 1200;
    expect(await result()).toBe("already formatted");
    google.tab(SHEET).rowCount = 1300;
    expect(await result()).toBe("formatted");
    expect(rulesOf()[0]?.ranges[0]).not.toHaveProperty("endRowIndex");
    // Two runs at the same moment have both written them.
    google.tab(SHEET).colourRules.push(...google.tab(SHEET).colourRules);
    expect(await result()).toBe("formatted");
    expect(rulesOf()).toHaveLength(1);
    expect(await result()).toBe("already formatted");
  });

  test("stay when another step sets its own", async () => {
    // Copies of a workflow have steps with the same id at the end.
    const [a, b] = ["workflow-1:step-1", "workflow-2:step-1"];
    const byStep: Record<string, object> = {
      [a]: { rowFormats: [fullyPaid] },
      [b]: { rowFormats: [paidInPart, fullyPaid] },
    };
    const result = async (stepId: string, settings = byStep[stepId] ?? {}) =>
      (await formatAs(stepId, settings)).data[0]?.result;
    google.tab(SHEET).colourRules = [byHand()];
    expect([await result(a), await result(b)]).toEqual([
      "formatted",
      "formatted",
    ]);
    const kept = structuredClone(rulesOf());
    expect(kept).toHaveLength(4);
    for (const stepId of [a, b, a]) {
      expect(await result(stepId)).toBe("already formatted");
    }
    expect(rulesOf()).toEqual(kept);

    // One changes, and one takes its rules out. The others stay where they are.
    expect(await result(b, { rowFormats: [paidInPart] })).toBe("formatted");
    expect(rulesOf()).toEqual([kept[0], kept[2], kept[3]]);
    expect(await result(a, {})).toBe("formatted");
    expect(rulesOf()).toEqual([kept[0], kept[3]]);
  });

  test("say so when somebody moved them at the same moment", async () => {
    await format({ rowFormats: [paidInPart] });
    google.afterwards = ({ what }) => {
      const tab = google.tab(SHEET);
      if (what === "rules") tab.colourRules = [byHand(), ...tab.colourRules];
    };
    const { failed } = await format({ rowFormats: [fullyPaid] });
    expect(failed[0]?.error).toBeInstanceOf(PermanentError);
    expect(failed[0]?.error.message).toContain("at the same moment");
  });
});

/** What was set in the cells of a row, beside their values. */
const looksOf = (row: number) => google.tab(SHEET).looks[row] ?? [];
const RUPEES = String.raw`[>=10000000]"₹ "##\,##\,##\,##0;[>=100000]"₹ "##\,##\,##0;"₹ "##,##0`;
const KM = String.raw`[>=10000000]##\,##\,##\,##0" km";[>=100000]##\,##\,##0" km";##,##0" km"`;

describe("the types of columns", () => {
  const rupees = ["TOTAL AMOUNT", "paid amount"].map((column) => ({
    column,
    type: "currency",
    amountsAs: "rupees",
  }));
  const km = { column: "JOB NO.", type: "unit", unit: "km" };
  const patterns = (row: number) =>
    looksOf(row).map(({ numberFormat }) => numberFormat?.pattern ?? null);
  const result = async (...columnFormats: object[]) => {
    const { data, failed } = await format({ columnFormats });
    return data[0]?.result ?? failed[0]?.error.message;
  };

  test("are set once, for every row below the names", async () => {
    const settings = {
      rowFormats: [paidInPart],
      columnFormats: [...rupees, km],
    };
    expect((await format(settings)).data).toEqual([SET]);
    expect(google.taken().sort()).toEqual(["cells", "format", "read", "rules"]);
    expect(looksOf(0)).toEqual([]);
    expect(patterns(1)).toEqual([KM, null, RUPEES, RUPEES]);
    expect(patterns(999)).toEqual([KM, null, RUPEES, RUPEES]);
    expect(google.tab(SHEET).looks).toHaveLength(1000);
    // The value in the cell is still the plain number.
    expect(google.tab(SHEET).rows[1]?.[2]).toBe("5000");

    expect((await format(settings)).data).toEqual([AS_IS]);
    expect(google.taken()).not.toContain("format");
  });

  test("are set again when a cell or a new row lacks them", async () => {
    await result(...rupees);
    google.tab(SHEET).looks[7]?.splice(3);
    expect(await result(...rupees)).toBe("formatted");
    google.tab(SHEET).rowCount = 1001;
    expect(await result(...rupees)).toBe("formatted");
    expect(patterns(1000)).toEqual([null, null, RUPEES, RUPEES]);
    expect(await result(...rupees)).toBe("already formatted");
  });

  test("leave the rules alone, and the other way round", async () => {
    await format({ rowFormats: [paidInPart] });
    const kept = structuredClone(rulesOf());
    google.calls.length = 0;
    await format({ rowFormats: [paidInPart], columnFormats: rupees });
    expect(rulesOf()).toEqual(kept);
    const sent = google.calls.find(({ what }) => what === "format");
    expect(JSON.stringify(sent?.request.body)).not.toContain("Conditional");
    // One that is no longer wanted stays, because a person may want it.
    await format({ rowFormats: [paidInPart] });
    expect(patterns(1)).toEqual([null, null, RUPEES, RUPEES]);
  });

  test("are written without a look when there is too much to read", async () => {
    google.intercept = ({ what }) => {
      if (what === "cells") throw new AnswerTooLargeError("too large");
      return undefined;
    };
    expect(await result(...rupees)).toBe("formatted");
    expect(patterns(1)).toEqual([null, null, RUPEES, RUPEES]);
  });

  test.each([
    [{ type: "number", numbersAs: "decimal" }, "NUMBER", /;##,##0\.00$/],
    [
      { type: "unit", unit: "kg", numbersAs: "decimal" },
      "NUMBER",
      /;##,##0\.00" kg"$/,
    ],
    [{ type: "percent" }, "PERCENT", /^0\.00%$/],
    [
      { type: "currency", amountsAs: "rupees-paise" },
      "CURRENCY",
      /"##,##0\.00$/,
    ],
    [{ type: "currency", amountsAs: "dollars" }, "CURRENCY", /^"\$"#,##0\.00$/],
    [
      { type: "currency", amountsAs: "other", symbol: "€" },
      "CURRENCY",
      /^"€ "#,##0\.00$/,
    ],
    // As the country of the spreadsheet writes it.
    [{ type: "text" }, "TEXT", undefined],
    [{ type: "date" }, "DATE", undefined],
    [{ type: "date-time" }, "DATE_TIME", undefined],
    [{ type: "time" }, "TIME", undefined],
  ])("%o", async (settings, type, pattern) => {
    const one = { column: "DISCOUNT", ...settings };
    expect(await result(one)).toBe("formatted");
    const { numberFormat } = looksOf(1)[4] ?? {};
    expect(numberFormat?.type).toBe(type);
    if (pattern) expect(numberFormat?.pattern).toMatch(pattern);
    else expect(numberFormat).not.toHaveProperty("pattern");
    expect(await result(one)).toBe("already formatted");
  });

  test("a dropdown and a box to tick go again with another type", async () => {
    const column = "DISCOUNT";
    const list = { column, type: "dropdown", options: ["Yes", "No"] };
    expect(await result(list)).toBe("formatted");
    expect(looksOf(1)[4]).toEqual({
      dataValidation: {
        condition: {
          type: "ONE_OF_LIST",
          values: [{ userEnteredValue: "Yes" }, { userEnteredValue: "No" }],
        },
        showCustomUi: true,
      },
    });
    expect(await result(list)).toBe("already formatted");
    expect(await result({ ...list, options: ["Yes"] })).toBe("formatted");
    const box = { column, type: "checkbox" };
    expect(await result(box)).toBe("formatted");
    expect(await result(box)).toBe("already formatted");
    expect(await result({ column, type: "percent" })).toBe("formatted");
    expect(Object.keys(looksOf(1)[4] ?? {})).toEqual(["numberFormat"]);
    expect(await result({ column, type: "none" })).toBe("formatted");
    expect(looksOf(1)[4]).toEqual({});
    expect(await result({ column, type: "none" })).toBe("already formatted");
  });

  test("a rule of a person that is no dropdown stays", async () => {
    const mine = { dataValidation: { condition: { type: "TEXT_IS_EMAIL" } } };
    google.tab(SHEET).looks = [[], [{}, mine]];
    await result({ column: "NAME", type: "text" });
    expect(looksOf(1)[1]).toEqual({ ...mine, numberFormat: { type: "TEXT" } });
  });

  test("a smart chip needs a table, and nothing is written without one", async () => {
    const people = { column: "NAME", type: "people" };
    expect(await result(...rupees, people)).toContain(
      "“NAME” cannot get the type “Smart chip: People”",
    );
    expect(google.taken()).not.toContain("format");
  });

  describe("in a table", () => {
    const table = () => google.tab(SHEET).tables[0] as unknown as Table;
    interface Table {
      columnProperties: {
        columnIndex?: number;
        columnName: string;
        columnType?: string;
        dataValidationRule?: object;
      }[];
    }
    beforeEach(() => {
      google.tab(SHEET).tables = [
        {
          tableId: "1",
          range: { endRowIndex: 2, endColumnIndex: 4 },
          columnProperties: COLUMNS.slice(0, 4).map((columnName, n) => ({
            ...(n > 0 && { columnIndex: n }),
            columnName,
            ...(n === 0 && { columnType: "DOUBLE" }),
          })),
        },
      ];
    });
    const types = () =>
      table().columnProperties.map(({ columnType }) => columnType);

    test("the column itself gets the type, and the others keep theirs", async () => {
      const wanted = [
        { column: "NAME", type: "people" },
        { column: "PAID AMOUNT", type: "dropdown", options: ["Yes"] },
        // This one stands beside the table.
        { column: "DISCOUNT", type: "checkbox" },
      ];
      expect(await result(...wanted)).toBe("formatted");
      expect(types()).toEqual(["DOUBLE", "PEOPLE_CHIP", undefined, "DROPDOWN"]);
      expect(
        table().columnProperties.map(({ columnName }) => columnName),
      ).toEqual(COLUMNS.slice(0, 4));
      expect(looksOf(1)[1]).toEqual({});
      expect(looksOf(1)[4]).toHaveProperty("dataValidation");
      expect(await result(...wanted)).toBe("already formatted");

      const none = ["PAID AMOUNT", "NAME"].map((column) => ({
        column,
        type: "none",
      }));
      expect(await result(...none)).toBe("formatted");
      expect(table().columnProperties[3]).not.toHaveProperty(
        "dataValidationRule",
      );
      expect(await result(...none)).toBe("already formatted");
    });

    test("an amount looks as chosen, and not as Google shows amounts", async () => {
      const [, , , paid] = table().columnProperties;
      if (paid) paid.columnType = "CURRENCY";
      expect(await result(...rupees)).toBe("formatted");
      expect(types()[3]).toBe("COLUMN_TYPE_UNSPECIFIED");
      expect(patterns(1)).toEqual([null, null, RUPEES, RUPEES]);
      expect(await result(...rupees)).toBe("already formatted");
    });
  });
});

describe("underline and capitals", () => {
  const names = () => google.tab(SHEET).rows.map((row) => row[1]);
  const underlined = () =>
    google
      .tab(SHEET)
      .looks.flatMap((row, at) => (row.some((one) => one.underline) ? at : []));
  beforeEach(() => {
    google.tab(SHEET).rows = [
      COLUMNS,
      ["1", "Asha", "5000", "yes", ""],
      ["2", "ravi", "10", "no", ""],
      [],
      ["3", "Asha", "9000", "no", ""],
    ];
    google.tab(SHEET).rowCount = 6;
  });
  const large = (more: object) => ({
    rows: "matching",
    conditions: [where("TOTAL AMOUNT", "greater_than", "100")],
    ...more,
  });

  test("are for the rows that match, and make no rule", async () => {
    const rowFormats = [large({ underline: true, capitals: true })];
    const { data, changed } = await format({ rowFormats });
    expect(data).toEqual([SET]);
    expect(names()).toEqual(["NAME", "ASHA", "ravi", undefined, "ASHA"]);
    expect(underlined()).toEqual([1, 4]);
    expect(rulesOf()).toEqual([]);
    // So that a trigger knows them as our own.
    expect(changed).toEqual({
      "0:2:1": "ASHA",
      "0:2:3": "YES",
      "0:5:1": "ASHA",
      "0:5:3": "NO",
    });
    expect((await format({ rowFormats })).data).toEqual([AS_IS]);
    // A new row gets them when the step runs again.
    google.tab(SHEET).rows.push(["4", "Udo", "700"]);
    expect((await format({ rowFormats })).data).toEqual([SET]);
    expect(names().at(-1)).toBe("UDO");
    expect(underlined()).toEqual([1, 4, 5]);
  });

  test("can be for every row, some columns and the names", async () => {
    const rowFormats = [
      { rows: "every", columns: ["NAME"], underline: true, capitals: true },
      { rows: "heading", underline: true, bold: true },
    ];
    await format({ rowFormats });
    expect(names()).toEqual(["NAME", "ASHA", "RAVI", undefined, "ASHA"]);
    expect(google.tab(SHEET).rows[1]?.[3]).toBe("yes");
    expect(underlined()).toEqual([0, 1, 2, 3, 4, 5]);
    expect(looksOf(1).map(({ underline }) => underline ?? false)).toEqual([
      false,
      true,
    ]);
    expect(rulesOf()).toHaveLength(1);
    expect((await format({ rowFormats })).data).toEqual([AS_IS]);
  });

  test("a formula, a choice, a smart chip and what is no text stay", async () => {
    const { rows } = google.tab(SHEET);
    rows.splice(1, 4, ["#A FORMULA", ...["paid", "@asha", "true", "12e4"]]);
    google.tab(SHEET).looks = [
      [],
      [
        {},
        { dataValidation: { condition: { type: "ONE_OF_LIST" } } },
        { chipRuns: [{}] },
      ],
    ];
    const before = structuredClone(rows);
    const { data } = await format({ rowFormats: [{ capitals: true }] });
    expect(data).toEqual([AS_IS]);
    expect(rows).toEqual(before);
  });

  test("never write the text of one row into another one", async () => {
    google.intercept = ({ what }) => {
      if (what === "format") {
        google.tab(SHEET).rows.splice(1, 0, ["9", "Zoe", "1", "", ""]);
      }
      return undefined;
    };
    await format({
      rowFormats: [large({ capitals: true, columns: ["NAME"] })],
    });
    expect(names()).toEqual([
      ...["NAME", "Zoe", "ASHA", "ravi", undefined, "ASHA"],
    ]);
  });

  test("say so when there is too much to read, before anything is written", async () => {
    google.intercept = ({ what }) => {
      if (what === "cells") throw new AnswerTooLargeError("too large");
      return undefined;
    };
    const { failed } = await format({
      rowFormats: [large({ bold: true, capitals: true })],
    });
    expect(failed[0]?.error.message).toContain("more than a step can read");
    expect(google.taken()).not.toContain("format");
  });
});

describe("what goes wrong", () => {
  test("a tab that is gone, or that names no columns, says so", async () => {
    google.tab(SHEET, 77).rows = [];
    const { failed, data } = await format(
      { sheetId: 5, rowFormats: [paidInPart] },
      { sheetId: 77, rowFormats: [paidInPart] },
      { rowFormats: [paidInPart] },
    );
    expect(data).toHaveLength(1);
    expect(failed.map(({ error }) => error.message)).toEqual([
      expect.stringContaining("no longer exists"),
      expect.stringContaining("must name the columns"),
    ]);
  });

  test("a column that is gone is named, and nothing is written", async () => {
    google.tab(SHEET).rows[0] = ["JOB NO.", "NAME", "AMOUNT"];
    for (const settings of [
      { rowFormats: [paidInPart] },
      { rowFormats: [fullyPaid] },
      { columnFormats: [{ column: "TOTAL AMOUNT", type: "text" }] },
    ]) {
      const { failed } = await format(settings);
      expect(failed[0]?.error.message).toContain("“TOTAL AMOUNT”");
    }
    expect(rulesOf()).toEqual([]);
  });

  test("a lost answer may be sent again", async () => {
    google.afterwards = ({ what }) => {
      if (what === "format") throw new NoAnswerError("lost");
    };
    const { failed } = await format({ rowFormats: [paidInPart] });
    expect(failed[0]?.error).toBeInstanceOf(NoAnswerError);
    google.afterwards = () => {};
    const { data } = await format({ rowFormats: [paidInPart] });
    expect(data).toEqual([AS_IS]);
  });
});

describe("the settings", () => {
  const seen = {
    spreadsheet: "Jobs",
    tab: "Private",
    columns: COLUMNS,
    connectionId: "connection-1",
  };
  const problemsWith = (settings: object) =>
    checkSettings(nodeOf("google-sheets"), {
      action: "format",
      spreadsheetId: SHEET,
      sheetId: "0",
      seen,
      ...settings,
    }).map(({ setting, message }) => `${setting}: ${message}`);
  const problems = (style: object) => problemsWith({ rowFormats: [style] });

  test("are accepted when they are complete", () => {
    expect(problems(paidInPart)).toEqual([]);
    expect(problemsWith({ rowFormats: [fullyPaid] })).toEqual([]);
    expect(problems({ rows: "every", italic: true })).toEqual([]);
    expect(problems({ rows: "every", capitals: true })).toEqual([]);
  });

  test("a style needs a look, and rows that it is for", () => {
    const noLook = "background: Choose a colour, or how the text looks";
    expect(problems({ rows: "every" })).toEqual([`rowFormats.0.${noLook}`]);
    // Capitals would rename the columns, which other steps know by their names.
    expect(problems({ rows: "heading", capitals: true })).toEqual([
      `rowFormats.0.${noLook}`,
    ]);
    expect(problems({ rows: "matching", bold: true })).toEqual([
      "rowFormats.0.conditions: Add a condition, or choose “Every row”",
    ]);
    expect(problems({ rows: "every", background: "yellow" })).toEqual([
      "rowFormats.0.background: Write a colour like #FCE8B2",
    ]);
    expect(
      problemsWith({ rowFormats: [{ rows: "formula", formula: "=" }] }),
    ).toEqual([
      `rowFormats.0.${noLook}`,
      "rowFormats.0.formula: Write a formula",
    ]);
  });

  test.each([
    ["greater_than", "much", "Write a number"],
    ["equals", " ", null],
    ["equals", "", "Write what to compare with"],
    ["has_word", " , ", "Write a word"],
    ["before", "31/12/2026", "Write a day"],
    ["before", "2026-12-31 09:30", "Write a day"],
    ["after", "7 days ago", null],
    ["is_empty", "", null],
  ])("a condition %s “%s” gives: %s", (operator, compareTo, message) => {
    const found = problems({
      rows: "matching",
      conditions: [where("NAME", operator, compareTo)],
      bold: true,
    });
    if (message === null) expect(found).toEqual([]);
    else expect(found[0]).toContain(`compareTo: ${message}`);
  });

  test("a column that the tab does not have is found, also in a formula", () => {
    const found = [
      ...problems({ ...paidInPart, columns: ["Phone"] }),
      ...problemsWith({
        rowFormats: [{ ...fullyPaid, formula: "[Phone] > 1" }],
      }),
    ];
    expect(found).toEqual([
      expect.stringContaining("rowFormats.0.columns.0: The tab has no column"),
      expect.stringContaining("rowFormats.0.formula: The tab has no column"),
    ]);
  });

  test("a column has one format, with what belongs to it", () => {
    const columnFormats = [
      { column: "Phone", type: "text" },
      { column: "NAME", type: "unit" },
      { column: "name", bold: true },
      { column: "DISCOUNT", type: "dropdown" },
      { column: "JOB NO.", type: "currency", amountsAs: "other" },
      { column: "PAID AMOUNT" },
      { column: "TOTAL AMOUNT", type: "unit", unit: '"km' },
    ];
    expect(problemsWith({ columnFormats: columnFormats.slice(0, 6) })).toEqual([
      "columnFormats.1.unit: Enter a unit",
      "columnFormats.2.column: “name” has a format already",
      "columnFormats.3.options: Add at least one option",
      "columnFormats.4.symbol: Enter a symbol",
      "columnFormats.5.type: Choose a type, a colour, or how the text looks",
      expect.stringContaining("columnFormats.0.column: The tab has no column"),
    ]);
    // It would end the text inside Google's format.
    expect(problemsWith({ columnFormats: columnFormats.slice(6) })).toEqual([
      expect.stringContaining("columnFormats.0.unit: It cannot have"),
    ]);
  });

  test("they take no value from another step", () => {
    // One item would otherwise change how the whole tab looks.
    expect(nodeOf("google-sheets").neverFilled).toEqual([
      "action",
      "headingRow",
      "ifThere",
      "newColumns",
      "columnFormats",
      "rowFormats",
    ]);
  });
});
