import { expect, test } from "vitest";
import {
  type Cell,
  type Tab,
  writeWorkbook,
} from "../packages/core/spreadsheets/workbook";
import { readWorkbook } from "./read-workbook";

async function* each<One>(all: One[]) {
  yield* all;
}

async function write(
  tabs: { name: string; columns: string[]; rows: Cell[][] }[],
  options: { timeZone?: string; rowsPerTab?: number } = {},
) {
  const parts: Uint8Array[] = [];
  const all: Tab[] = tabs.map((tab) => ({ ...tab, rows: each(tab.rows) }));
  await writeWorkbook(each(all), {
    timeZone: "Asia/Kolkata",
    ...options,
    write: async (bytes) => {
      parts.push(bytes);
    },
  });
  return readWorkbook(Buffer.concat(parts));
}

const oneTab = async (rows: Cell[][], timeZone?: string) => {
  const [tab] = await write([{ name: "Runs", columns: ["A"], rows }], {
    ...(timeZone && { timeZone }),
  });
  return tab?.rows.slice(1).flat();
};

test("texts, numbers and yes or no stay what they are", async () => {
  const kept = ["=1+1", " a & <b> \"c\"\n'd' ", "नमस्ते 😀", "_x0041_", "007"];
  const values = [...kept, 0, -1.5, 1e-7, true, false, null];
  expect(await oneTab(values.map((value) => [value]))).toEqual(values);
});

test("what Excel cannot hold is written so that it can", async () => {
  const [long, controls, half, phone, none] =
    (await oneTab([
      ["x".repeat(40_000)],
      ["a\0b\u0008c\tz\uffff"],
      ["\ud83d alone"],
      [919_876_543_210],
      [""],
    ])) ?? [];
  expect(long).toHaveLength(32_767);
  expect(long).toMatch(/x … \(cut here, because a cell holds no more\)$/);
  expect(controls).toBe("abc\tz");
  expect(half).toBe("\ufffd alone");
  // As a number it would be shown as 9.2E+11.
  expect(phone).toBe("919876543210");
  expect(none).toBeNull();
});

test("a date is what the clocks of the workspace showed", async () => {
  const at = new Date("2026-12-31T20:00:00Z");
  // 1 January 2027 at 01:30, and 31 December 2026 at 15:00.
  expect(await oneTab([[at]], "Asia/Kolkata")).toEqual([46_388 + 1.5 / 24]);
  expect(await oneTab([[at]], "America/New_York")).toEqual([46_387 + 15 / 24]);
});

test("tabs get names that Excel allows, each a different one", async () => {
  const names = [
    ...["Runs", "Send: mail/letter?", "runs", "'", "History".repeat(9)],
    ...["History".repeat(9), "Runs", "History"],
  ];
  const tabs = await write(
    names.map((name) => ({ name, columns: ["A"], rows: [] })),
  );
  expect(tabs.map(({ name }) => name)).toEqual([
    ...["Runs", "Send  mail letter", "runs 2", "Step"],
    "HistoryHistoryHistoryHistoryHis",
    "HistoryHistoryHistoryHistoryH 2",
    ...["Runs 3", "History 2"],
  ]);
});

test("rows that do not fit into a tab go on in the next one", async () => {
  const rows = Array.from({ length: 5 }, (_, at) => [at]);
  const tabs = await write(
    [
      { name: "Runs", columns: ["A"], rows },
      { name: "Mail", columns: ["B"], rows: rows.slice(0, 2) },
    ],
    { rowsPerTab: 3 },
  );
  expect(tabs).toEqual([
    { name: "Runs", rows: [["A"], [0], [1]] },
    { name: "Runs 2", rows: [["A"], [2], [3]] },
    { name: "Runs 3", rows: [["A"], [4]] },
    { name: "Mail", rows: [["B"], [0], [1]] },
  ]);
});
