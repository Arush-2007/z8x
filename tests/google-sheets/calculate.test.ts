import type { JsonObject } from "@z8x/core/contracts";
import { PermanentError } from "@z8x/core/node-format";
import { checkSettings } from "@z8x/core/references";
import { beforeEach, describe, expect, test } from "vitest";
import { FakeGoogle } from "./fake-google";
import { act, nodeOf, SHEET } from "./setup";

const CAR = "VEHICLE NUMBER";
const TOTAL = "TOTAL AMOUNT";
const PAID = "PAID AMOUNT";

let google: FakeGoogle;
beforeEach(() => {
  google = new FakeGoogle({
    [SHEET]: [
      {
        title: "JOB-NUMBER",
        rows: [
          ["JOB", CAR, TOTAL, PAID],
          ["101", "RJ00AA0001", "5000", "3000"],
          ["102", "RJ00AA0002", "3500", "3500"],
          [],
          ["103", "RJ00AA0001", "2000", ""],
          ["104", "", "900", "900"],
        ],
      },
    ],
  });
});

const calculate = (...settings: object[]) =>
  act(google, "calculate", ...settings);
const of = (how: string, column = TOTAL) => ({ how, column });
const car = (compareTo: string) => ({
  onlyConditions: [{ column: CAR, operator: "equals", compareTo }],
});
/** The results of one step, as the next one gets them. */
const results = async (settings: object) => {
  const { data, failed } = await calculate(settings);
  expect(failed).toEqual([]);
  return data.map(({ row }) => row);
};

describe("calculating", () => {
  test("adds up one car, and every row without a condition", async () => {
    const calculations = [of("total")];
    const { given } = await calculate(
      { ...car("RJ00AA0001"), calculations },
      { calculations },
    );
    expect(given).toMatchObject([
      {
        data: {
          rowNumber: null,
          row: { "Total of TOTAL AMOUNT": "7000", "Number of rows": "2" },
          result: "calculated",
        },
        branch: "calculated",
      },
      {
        data: {
          row: { "Total of TOTAL AMOUNT": "11400", "Number of rows": "4" },
        },
      },
    ]);
    // Both items together, and nothing is written.
    expect(google.taken()).toEqual(["read"]);
    const { output } = nodeOf("google-sheets");
    for (const { data } of given) expect(output.parse(data)).toEqual(data);
  });

  test("gives one result for each car, and leaves out rows without one", async () => {
    const calculations = [of("total"), of("total", PAID)];
    expect(await results({ calculations, eachOf: CAR })).toEqual([
      {
        [CAR]: "RJ00AA0001",
        "Total of TOTAL AMOUNT": "7000",
        "Total of PAID AMOUNT": "3000",
        "Number of rows": "2",
      },
      {
        [CAR]: "RJ00AA0002",
        "Total of TOTAL AMOUNT": "3500",
        "Total of PAID AMOUNT": "3500",
        "Number of rows": "1",
      },
    ]);
  });

  test("capitals make another car, as they do for a condition", async () => {
    google.tab(SHEET).rows[2] = ["102", "rj00aa0001", "3500", "0"];
    const calculations = [of("total")];
    const [first, second] = await results({ calculations, eachOf: CAR });
    expect([first, second]).toMatchObject([
      { "Total of TOTAL AMOUNT": "7000" },
      { "Total of TOTAL AMOUNT": "3500" },
    ]);
    const { [CAR]: _, ...same } = first as Record<string, string>;
    const one = await results({ ...car("RJ00AA0001"), calculations });
    expect(one).toEqual([same]);
  });

  test("all five skip empty cells", async () => {
    const calculations = [
      ...["total", "count", "average", "smallest", "largest"],
    ].map((how) => of(how, PAID));
    expect(await results({ calculations })).toEqual([
      {
        "Total of PAID AMOUNT": "7400",
        "Count of PAID AMOUNT": "3",
        "Average of PAID AMOUNT": "2466.66666666667",
        "Smallest of PAID AMOUNT": "900",
        "Largest of PAID AMOUNT": "3500",
        "Number of rows": "4",
      },
    ]);
    // Of a column with nothing in it, only two have an answer.
    for (const row of google.tab(SHEET).rows.slice(1)) row[3] = "";
    expect(await results({ calculations })).toEqual([
      {
        "Total of PAID AMOUNT": "0",
        "Count of PAID AMOUNT": "0",
        "Average of PAID AMOUNT": "",
        "Smallest of PAID AMOUNT": "",
        "Largest of PAID AMOUNT": "",
        "Number of rows": "4",
      },
    ]);
  });

  test("a text among the amounts stops it and names the row, except for a count", async () => {
    google.tab(SHEET).rows[4] = ["103", "RJ00AA0001", "paid", ""];
    const { failed, data } = await calculate(
      { calculations: [of("total")] },
      { calculations: [of("count")] },
      { ...car("RJ00AA0002"), calculations: [of("total")] },
    );
    expect(failed).toMatchObject([{ from: [0] }]);
    expect(failed[0]?.error).toBeInstanceOf(PermanentError);
    expect(failed[0]?.error.message).toMatch(
      /^Row 5, column “TOTAL AMOUNT”: “paid” is not a number/,
    );
    expect(data.map(({ row }) => row)).toEqual([
      { "Count of TOTAL AMOUNT": "4", "Number of rows": "4" },
      { "Total of TOTAL AMOUNT": "3500", "Number of rows": "1" },
    ]);
    for (const text of ["0x10", "₹ 500", "#N/A", "Infinity", "1e999"]) {
      google.tab(SHEET).rows[4] = ["103", "RJ00AA0001", text, ""];
      const { failed } = await calculate({ calculations: [of("largest")] });
      expect(failed[0]?.error.message).toContain(`“${text}” is not a number`);
    }
  });

  test("a long column of amounts with paise ends in the right digit", async () => {
    google.tab(SHEET).rows = [
      [TOTAL],
      ...Array.from({ length: 50_000 }, () => ["1234.1"]),
      ["-0.05"],
    ];
    expect(await results({ calculations: [of("total")] })).toMatchObject([
      { "Total of TOTAL AMOUNT": "61704999.95" },
    ]);
  });

  test("goes another way when no row is left", async () => {
    const calculations = [of("total")];
    google.tab(SHEET).rows[1] = ["101", " ", "5000", "3000"];
    const { given } = await calculate(
      { ...car("RJ99"), calculations },
      // Usually from a missing field. It must not add up the rows without a car.
      { ...car(""), calculations },
      {
        onlyConditions: [
          { column: "JOB", operator: "equals", compareTo: "101" },
        ],
        calculations,
        eachOf: CAR,
      },
    );
    const notFound = { rowNumber: null, row: {}, result: "not found" };
    expect(given).toHaveLength(3);
    for (const { data, branch } of given as typeof given &
      { branch?: string }[]) {
      expect({ data, branch }).toEqual({ data: notFound, branch: "not-found" });
    }
  });

  test("a column that is gone is named", async () => {
    const { failed } = await calculate(
      { calculations: [of("total", "DUE")] },
      { calculations: [of("total")], eachOf: "CAR" },
    );
    expect(failed.map(({ error }) => error.message)).toEqual([
      expect.stringMatching(/^The tab has no column “DUE”/),
      expect.stringMatching(/^The tab has no column “CAR”/),
    ]);
  });
});

test("its settings are checked before anything runs", () => {
  const seen = {
    spreadsheet: "MAHINDRA AGENCY",
    tab: "JOB-NUMBER",
    columns: ["JOB", CAR, TOTAL, PAID, "Number of rows"],
    connectionId: "connection-1",
  };
  const problemsOf = (settings: object) =>
    checkSettings(nodeOf("google-sheets"), {
      ...{ action: "calculate", spreadsheetId: SHEET, sheetId: "0", seen },
      ...settings,
    } as JsonObject).map(({ setting, message }) => `${setting}: ${message}`);

  const calculations = [of("total"), of("average"), of("total", PAID)];
  expect(problemsOf({ calculations, eachOf: CAR })).toEqual([]);
  expect(problemsOf({})).toEqual(["calculations: Add a calculation"]);
  expect(problemsOf({ calculations: [of("total", "")] })).toEqual([
    "calculations.0.column: Choose a column",
  ]);
  const twice = [...calculations, of("total", "total amount")];
  expect(problemsOf({ calculations: twice })).toEqual([
    "calculations.3.column: “Total of total amount” is calculated already",
  ]);
  expect(problemsOf({ calculations, eachOf: "Number of rows" })).toEqual([
    expect.stringMatching(/^eachOf: A result is called “Number of rows” too/),
  ]);
  const gone = { onlyConditions: [{ column: "CITY", operator: "is_empty" }] };
  expect(
    problemsOf({ ...gone, calculations: [of("total", "DUE")], eachOf: "CAR" }),
  ).toEqual([
    expect.stringMatching(/^onlyConditions.0.column: .*“CITY”/),
    expect.stringMatching(/^calculations.0.column: .*“DUE”/),
    expect.stringMatching(/^eachOf: .*“CAR”/),
  ]);
});
