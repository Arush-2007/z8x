import type { Json } from "@z8x/core/contracts";
import {
  AnswerTooLargeError,
  NoAnswerError,
  PermanentError,
} from "@z8x/core/node-format";
import { checkSettings } from "@z8x/core/references";
import { beforeEach, describe, expect, test } from "vitest";
import { FakeGoogle } from "./fake-google";
import { nodeOf, run, runAs, SHEET } from "./setup";

const COLUMNS = ["JOB NO.", "NAME", "TOTAL AMOUNT", "PAID AMOUNT", "DISCOUNT"];
const GREEN = "#B7E1CD";
const YELLOW = "#FCE8B2";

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

const format = (...settings: object[]) =>
  run("google-sheets-format", google, ...settings);
/** The same by another step. */
const formatAs = (stepId: string, ...settings: object[]) =>
  runAs(stepId, "google-sheets-format", google, ...settings);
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
    const rules = [fullyPaid, paidInPart];
    const first = await format({ rules }, { rules }, { rules });
    expect(first.data).toEqual(Array(3).fill({ rules: 2, result: "changed" }));
    expect(google.taken().sort()).toEqual(["format", "read", "rules"]);
    const kept = structuredClone(rulesOf());

    const again = await format({ rules });
    expect(again.data).toEqual([{ rules: 2, result: "already there" }]);
    expect(google.taken().sort()).toEqual(["read", "rules"]);
    expect(rulesOf()).toEqual(kept);
    expect(rulesOf(77)).toEqual([]);
  });

  test("cover all rows below the names, and change only what is chosen", async () => {
    await format({ rules: [fullyPaid] });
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
    await format({ rules: [paidInPart] });
    expect(rulesOf()[0]?.booleanRule.format).toEqual({
      backgroundColor: expect.anything(),
    });
  });

  test("can be for some columns, for every row and for the names", async () => {
    await format({
      rules: [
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
      rules: [
        { rows: "heading", bold: true },
        {
          rows: "every",
          columns: ["JOB NO.", "DISCOUNT", "PAID AMOUNT"],
          textColour: "#ff0000",
        },
      ],
    });
    expect(data).toEqual([{ rules: 2, result: "already there" }]);
  });

  test("that a person made stay, below those of the step", async () => {
    google.tab(SHEET).colourRules = [byHand(1), byHand(0.5)];
    await format({ rules: [fullyPaid, paidInPart] });
    expect(formulas().slice(2)).toEqual(["by hand", "by hand"]);
    // Somebody moves one above ours, and one of ours to the end.
    const [a, b, c, d] = google.tab(SHEET).colourRules as [
      Json,
      Json,
      Json,
      Json,
    ];
    google.tab(SHEET).colourRules = [c, a, d, b];
    await format({ rules: [paidInPart] });
    expect(google.tab(SHEET).colourRules).toMatchObject([c, {}, d]);
    expect(formulas()[1]).toContain("$D2");
  });

  test("are taken out when the list is empty, also of an empty tab", async () => {
    google.tab(SHEET).colourRules = [byHand()];
    await format({ rules: [paidInPart] });
    google.tab(SHEET).rows = [];
    const { data } = await format({ rules: [] });
    expect(data).toEqual([{ rules: 0, result: "changed" }]);
    expect(formulas()).toEqual(["by hand"]);
  });

  test("are brought up to date after a change in the tab", async () => {
    const rules = [paidInPart];
    const result = async () => (await format({ rules })).data[0]?.result;
    await result();
    // A column was put in front, and Google moves only its own range.
    google.tab(SHEET).rows[0] = ["S.NO.", ...COLUMNS];
    expect(await result()).toBe("changed");
    expect(formulas()[0]).toContain("$E2");
    // The tab has grown, and the rule with it.
    google.tab(SHEET).rowCount = 1200;
    expect(await result()).toBe("already there");
    // An end at the last row is as good as none, until the tab grows below it.
    const [range = {}] = rulesOf()[0]?.ranges ?? [];
    range.endRowIndex = 1200;
    expect(await result()).toBe("already there");
    google.tab(SHEET).rowCount = 1300;
    expect(await result()).toBe("changed");
    expect(rulesOf()[0]?.ranges[0]).not.toHaveProperty("endRowIndex");
    // Two runs at the same moment have both written them.
    google.tab(SHEET).colourRules.push(...google.tab(SHEET).colourRules);
    expect(await result()).toBe("changed");
    expect(rulesOf()).toHaveLength(1);
    expect(await result()).toBe("already there");
  });

  test("stay when another step sets its own", async () => {
    // Copies of a workflow have steps with the same id at the end.
    const [a, b] = ["workflow-1:step-1", "workflow-2:step-1"];
    const byStep = { [a]: [fullyPaid], [b]: [paidInPart, fullyPaid] };
    const result = async (stepId: string, rules = byStep[stepId]) =>
      (await formatAs(stepId, { rules })).data[0]?.result;
    google.tab(SHEET).colourRules = [byHand()];
    expect([await result(a), await result(b)]).toEqual(["changed", "changed"]);
    const kept = structuredClone(rulesOf());
    expect(kept).toHaveLength(4);
    for (const stepId of [a, b, a]) {
      expect(await result(stepId)).toBe("already there");
    }
    expect(rulesOf()).toEqual(kept);

    // One changes, and one takes its rules out. The others stay where they are.
    expect(await result(b, [paidInPart])).toBe("changed");
    expect(rulesOf()).toEqual([kept[0], kept[2], kept[3]]);
    expect(await result(a, [])).toBe("changed");
    expect(rulesOf()).toEqual([kept[0], kept[3]]);
  });

  test("from before they named their step belong to the first that finds them", async () => {
    await format({ rules: [fullyPaid] });
    const [old] = structuredClone(rulesOf());
    const value = old?.booleanRule.condition.values?.[0];
    if (!old || !value) throw new Error("There is no rule");
    value.userEnteredValue = value.userEnteredValue.replace(/, step \w+/, "");
    expect(value.userEnteredValue).toContain('"Set by Guideboard"');
    google.tab(SHEET).colourRules = [old, byHand()] as Json[];

    await format({ rules: [paidInPart] });
    expect(formulas()).toEqual([expect.stringContaining(", step "), "by hand"]);
    await formatAs("workflow-1:step-2", { rules: [fullyPaid] });
    expect(rulesOf()).toHaveLength(3);
  });

  test("say so when somebody moved them at the same moment", async () => {
    await format({ rules: [paidInPart] });
    google.afterwards = ({ what }) => {
      const tab = google.tab(SHEET);
      if (what === "rules") tab.colourRules = [byHand(), ...tab.colourRules];
    };
    const { failed } = await format({ rules: [fullyPaid] });
    expect(failed[0]?.error).toBeInstanceOf(PermanentError);
    expect(failed[0]?.error.message).toContain("at the same moment");
  });
});

describe("the number formats of a tab", () => {
  const rupees = { columns: ["TOTAL AMOUNT", "paid amount"] };
  const km = { columns: ["JOB NO."], showAs: "unit", unit: "km" };
  const formatsOf = (row: number) => google.tab(SHEET).numberFormats[row];
  const RUPEES = String.raw`[>=10000000]"₹ "##\,##\,##\,##0;[>=100000]"₹ "##\,##\,##0;"₹ "##,##0`;
  const KM = String.raw`[>=10000000]##\,##\,##\,##0" km";[>=100000]##\,##\,##0" km";##,##0" km"`;

  test("are set once, for every row below the names", async () => {
    const numberFormats = [rupees, km];
    const first = await format({ rules: [paidInPart], numberFormats });
    expect(first.data).toEqual([{ rules: 3, result: "changed" }]);
    expect(google.taken().sort()).toEqual([
      "format",
      "numbers",
      "read",
      "rules",
    ]);
    expect(formatsOf(0)).toBeUndefined();
    expect(formatsOf(1)).toEqual([KM, null, RUPEES, RUPEES]);
    expect(formatsOf(999)).toEqual([KM, null, RUPEES, RUPEES]);
    expect(formatsOf(1000)).toBeUndefined();
    // The value in the cell is still the plain number.
    expect(google.tab(SHEET).rows[1]?.[2]).toBe("5000");

    const again = await format({ rules: [paidInPart], numberFormats });
    expect(again.data).toEqual([{ rules: 3, result: "already there" }]);
    expect(google.taken()).not.toContain("format");
  });

  test("are set again when a cell or a new row lacks them", async () => {
    const result = async () =>
      (await format({ numberFormats: [rupees] })).data[0]?.result;
    await result();
    google.tab(SHEET).numberFormats[7] = [null, null, RUPEES];
    expect(await result()).toBe("changed");
    google.tab(SHEET).rowCount = 1001;
    expect(await result()).toBe("changed");
    expect(formatsOf(1000)).toEqual([null, null, RUPEES, RUPEES]);
    expect(await result()).toBe("already there");
  });

  test("leave the colour rules alone, and the other way round", async () => {
    await format({ rules: [paidInPart] });
    const kept = structuredClone(rulesOf());
    google.calls.length = 0;
    await format({ rules: [paidInPart], numberFormats: [rupees] });
    expect(rulesOf()).toEqual(kept);
    const sent = google.calls.find(({ what }) => what === "format");
    expect(JSON.stringify(sent?.request.body)).not.toContain("Conditional");
    // One that is no longer wanted stays, because a person may want it.
    await format({ rules: [paidInPart] });
    expect(formatsOf(1)).toEqual([null, null, RUPEES, RUPEES]);
  });

  test("of one step leave the colours of another step in the same tab", async () => {
    await formatAs("workflow-1:step-1", { rules: [fullyPaid, paidInPart] });
    const kept = structuredClone(rulesOf());
    const numbers = { numberFormats: [rupees] };
    await formatAs("workflow-1:step-2", numbers);
    expect(rulesOf()).toEqual(kept);
    expect(formatsOf(1)).toEqual([null, null, RUPEES, RUPEES]);
    // Neither finds anything to do in the next run.
    const again = [
      await formatAs("workflow-1:step-1", { rules: [fullyPaid, paidInPart] }),
      await formatAs("workflow-1:step-2", numbers),
    ];
    expect(again.map(({ data }) => data[0]?.result)).toEqual([
      "already there",
      "already there",
    ]);
  });

  test("are written without a look when there is too much to read", async () => {
    google.intercept = ({ what }) => {
      if (what === "numbers") throw new AnswerTooLargeError("too large");
      return undefined;
    };
    const { data } = await format({ numberFormats: [rupees] });
    expect(data).toEqual([{ rules: 1, result: "changed" }]);
    expect(formatsOf(1)).toEqual([null, null, RUPEES, RUPEES]);
  });

  test("can show paise", async () => {
    await format({
      numberFormats: [{ ...rupees, showAs: "rupees-paise" }],
    });
    expect(formatsOf(1)?.[2]).toMatch(/"₹ "##,##0\.00$/);
  });
});

describe("what goes wrong", () => {
  test("a tab that is gone, or that names no columns, says so", async () => {
    google.tab(SHEET, 77).rows = [];
    const { failed, data } = await format(
      { sheetId: 5, rules: [paidInPart] },
      { sheetId: 77, rules: [paidInPart] },
      { rules: [paidInPart] },
    );
    expect(data).toHaveLength(1);
    expect(failed.map(({ error }) => error.message)).toEqual([
      expect.stringContaining("no longer exists"),
      expect.stringContaining("must name the columns"),
    ]);
  });

  test("a column that is gone is named, and nothing is written", async () => {
    google.tab(SHEET).rows[0] = ["JOB NO.", "NAME", "AMOUNT"];
    for (const rule of [paidInPart, fullyPaid]) {
      const { failed } = await format({ rules: [rule] });
      expect(failed[0]?.error.message).toContain("“TOTAL AMOUNT”");
    }
    expect(rulesOf()).toEqual([]);
  });

  test("a lost answer may be sent again", async () => {
    google.afterwards = ({ what }) => {
      if (what === "format") throw new NoAnswerError("lost");
    };
    const { failed } = await format({ rules: [paidInPart] });
    expect(failed[0]?.error).toBeInstanceOf(NoAnswerError);
    google.afterwards = () => {};
    const { data } = await format({ rules: [paidInPart] });
    expect(data).toEqual([{ rules: 1, result: "already there" }]);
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
    checkSettings(nodeOf("google-sheets-format"), {
      spreadsheetId: SHEET,
      sheetId: "0",
      seen,
      ...settings,
    }).map(({ setting, message }) => `${setting}: ${message}`);
  const problems = (rule: object) => problemsWith({ rules: [rule] });

  test("are accepted when they are complete", () => {
    expect(problems(paidInPart)).toEqual([]);
    expect(problems(fullyPaid)).toEqual([]);
    expect(problems({ rows: "every", italic: true })).toEqual([]);
  });

  test("a rule needs a style, and rows that it is for", () => {
    expect(problems({ rows: "every" })).toEqual([
      "rules.0.background: Choose a colour, or how the text looks",
    ]);
    expect(problems({ bold: true })).toEqual([
      "rules.0.conditions: Add a condition, or choose “Every row”",
    ]);
    expect(problems({ rows: "formula", bold: true, formula: "=" })).toEqual([
      "rules.0.formula: Write a formula",
    ]);
    expect(problems({ rows: "every", background: "yellow" })).toEqual([
      "rules.0.background: Write a colour like #FCE8B2",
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
      conditions: [where("NAME", operator, compareTo)],
      bold: true,
    });
    if (message === null) expect(found).toEqual([]);
    else expect(found[0]).toContain(`compareTo: ${message}`);
  });

  test("a column that the tab does not have is found, also in a formula", () => {
    const found = [
      ...problems({ ...paidInPart, columns: ["Phone"] }),
      ...problems({ ...fullyPaid, formula: "[Phone] > 1" }),
    ];
    expect(found).toEqual([
      expect.stringContaining("rules.0.columns.0: The tab has no column"),
      expect.stringContaining("rules.0.formula: The tab has no column"),
    ]);
  });

  test("a number format needs columns of its own, and a unit", () => {
    const numberFormats = [
      { columns: ["NAME", "Phone"] },
      { columns: ["name"], showAs: "unit" },
      { columns: [] },
    ];
    expect(problemsWith({ numberFormats })).toEqual([
      "numberFormats.2.columns: Choose at least one column",
      expect.stringContaining("numberFormats.0.columns.1: The tab has no"),
      "numberFormats.1.unit: Enter a unit",
      "numberFormats.1.columns.0: “name” has a number format already",
    ]);
  });

  test("they take no value from another step", () => {
    // One item would otherwise change how the whole tab looks.
    expect(nodeOf("google-sheets-format").neverFilled).toEqual([
      "rules",
      "numberFormats",
    ]);
  });
});
