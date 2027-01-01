import { expect, test } from "vitest";
import { hashOf } from "../shared/google-sheets/hash";
import { tableOf } from "../shared/google-sheets/table";
import { changesBetween } from "./changes";
import { fromText, seenIn, toText } from "./seen";

const names = ["Name", "Phone", "City", "Status"];
const seen = (rows: string[][]) => seenIn(tableOf([names, ...rows]));
const places = (before: string[][], now: string[][]) =>
  changesBetween(seen(before), seen(now)).changed.map(({ index, columns }) =>
    columns === null ? `added ${index}` : `changed ${index}:${columns}`,
  );

/** Always the same numbers, so a failure can be repeated. */
function randomly(seed: number) {
  let state = seed;
  return (below: number) => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fffffff;
    return state % below;
  };
}

const lead = (n: number, status = "New") => [
  `lead ${n}`,
  `98${n}`,
  ["Pune", "Goa"][n % 2] ?? "",
  status,
];

test("finds exactly the rows that were added or edited, whatever else moved", () => {
  for (let seed = 1; seed <= 200; seed++) {
    const random = randomly(seed);
    const before = Array.from({ length: 5 + random(40) }, (_, n) => lead(n));
    const now = before.map((row) => [...row]);
    if (seed % 3 === 0)
      now.sort((a, b) => (a[1] ?? "").localeCompare(b[1] ?? ""));
    if (seed % 4 === 0) now.splice(random(now.length), 1);

    const edited = now[random(now.length)] as string[];
    edited[3] = "Called";
    const added = Array.from({ length: random(4) }, (_, n) =>
      lead(1_000 + n, "Fresh"),
    );
    for (const row of added) now.splice(random(now.length + 1), 0, row);

    const expected = now.flatMap((row, index) =>
      added.includes(row)
        ? `added ${index}`
        : row === edited
          ? `changed ${index}:3`
          : [],
    );
    expect(places(before, now), `seed ${seed}`).toEqual(expected);
  }
});

/** As many people keep their leads: a few columns tell them apart, others repeat. */
const heads = ["No.", "Name", "Phone", "Source", "Date", "Status", "Age"];
const full = (n: number) => [
  "",
  `lead ${n}`,
  n % 5 === 0 ? "" : `98${n}`,
  "Website",
  "22/12/2026",
  "New",
  `${n % 40}`,
];
/** What `=ROW()` and a number of days would show. */
const workedOut = (rows: string[][], days: number) =>
  rows.map((row, index) => [
    `${index + 1}`,
    ...row.slice(1, -1),
    `${Number(row.at(-1)) + days}`,
  ]);
const between = (names: string[], before: string[][], now: string[][]) =>
  changesBetween(
    seenIn(tableOf([names, ...before])),
    seenIn(tableOf([names, ...now])),
  );
const added = ({ changed }: ReturnType<typeof between>) =>
  changed.filter(({ columns }) => columns === null).map(({ index }) => index);

test("every new row is found, and no other, in tabs of any size that work out columns again", () => {
  for (let seed = 1; seed <= 150; seed++) {
    const random = randomly(seed);
    const count = [2, 5, 30, 499, 501, 2_000][seed % 6] as number;
    const before = Array.from({ length: count }, (_, n) => full(n));
    const now = before.map((row) => [...row]);
    if (seed % 5 === 0) now.sort(() => random(3) - 1);
    // One is deleted, the last ones are, or most of them.
    if (seed % 4 === 1) now.splice(random(now.length), 1);
    if (seed % 4 === 2) now.splice(-1 - random(3));
    if (seed % 4 === 3) now.splice(1);
    if (now[0]) now[0][5] = "Called";
    const fresh = Array.from({ length: 1 + random(3) }, (_, n) =>
      full(5_031 + n),
    );
    for (const row of fresh) {
      now.splice(seed % 2 ? now.length : random(now.length + 1), 0, row);
    }
    const expected = now.flatMap((row, index) =>
      fresh.includes(row) ? index : [],
    );
    const days = seed % 3 === 0 ? 1 : 0;
    const changes = between(heads, workedOut(before, 0), workedOut(now, days));
    expect(added(changes), `seed ${seed}`).toEqual(expected);
    const left = new Set(now.map(([, name]) => name));
    const gone = before.flatMap(([, name], index) =>
      left.has(name) ? [] : index,
    );
    expect(changes.deleted, `seed ${seed}`).toEqual(gone);
  }
});

test("a row typed where another one was deleted is new, also when it was the only one", () => {
  const row = (name: string, phone: string) => [
    name,
    phone,
    "Website",
    "22/12/2026",
    "New",
  ];
  const names = ["Name", "Phone", "Source", "Date", "Status"];
  const others = [row("Ravi", "2"), row("Mina", "3")];
  for (const rest of [[], others]) {
    const before = [...rest, row("Asha", "1")];
    const now = [...rest, row("Tara", "9")];
    expect(added(between(names, before, now))).toEqual([rest.length]);
    // One of them was only corrected.
    const corrected = [...rest, row("Asha K.", "1")];
    expect(added(between(names, before, corrected))).toEqual([]);
  }
});

/** People who share a few names, and only a phone number tells them apart. */
const customer = (n: number) => [`name ${(n * 7) % 60}`, `98${n}`, "New"];

test("a corrected phone number does not make a customer new", () => {
  const names = ["Name", "Phone", "Status"];
  const before = Array.from({ length: 300 }, (_, n) => customer(n));
  for (const at of [0, 120, 299]) {
    const now = before.map((row) => [...row]);
    (now[at] as string[])[1] = "8000";
    now.push(customer(5_000));
    expect(added(between(names, before, now)), `row ${at}`).toEqual([300]);
  }
});

test("a tab of common names that is filled in and sorted has no more new rows than it grew", () => {
  const names = ["Name", "Source", "Status"];
  for (const count of [40, 499, 700, 2_500]) {
    const before = Array.from({ length: count }, (_, n) => [
      `name ${(n * 7) % 60}`,
      ["Web", "Ad", "Call"][n % 3] ?? "",
      "New",
    ]);
    const now = before
      .map(([name = "", source = ""]) => [name, source, "Sent"])
      .toSorted(([a = ""], [b = ""]) => a.localeCompare(b));
    expect(added(between(names, before, now)), `${count} rows`).toEqual([]);
    now.push(["name 7", "Web", "New"]);
    expect(added(between(names, before, now)), `${count} rows`).toHaveLength(1);
  }
});

test("without a column that tells rows apart, a tab that changes everywhere is not new", () => {
  for (const count of [11, 499, 501, 5_000]) {
    const before = Array.from({ length: count }, (_, n) => [
      `shop ${n % 3}`,
      `${n + 0.5}`,
    ]);
    const now = before.map(([shop = ""], n) => [shop, `${n * 7 + 90_000}`]);
    const names = ["Shop", "Price"];
    expect(added(between(names, before, now)), `${count} rows`).toEqual([]);
    now.push(["shop 1", "7"]);
    expect(added(between(names, before, now)), `${count} rows`).toHaveLength(1);
  }
});

test("filling in a row that was half typed changes it", () => {
  const rows = [lead(1), ["Tara", "", "", ""]];
  const now = [lead(1), ["Tara", "123", "Goa", "New"], lead(2)];
  expect(places(rows, now)).toEqual(["changed 1:1,2,3", "added 2"]);
});

test("a large tab that is sorted, and one that changed everywhere, take little time", () => {
  const before = Array.from({ length: 50_000 }, (_, n) => lead(n));
  const start = performance.now();
  expect(places(before, before.toReversed())).toEqual([]);
  const now = before.map(([name = "", , city = ""], n) => [
    name,
    `${n}`,
    city,
    "Called",
  ]);
  expect(places(before, now)).toHaveLength(50_000);
  expect(places(before, now.toReversed())).toHaveLength(50_000);
  expect(performance.now() - start).toBeLessThan(5_000);
});

test("hashes survive being saved, and only an empty cell is 0", () => {
  const { cells } = seen([lead(1), ["", "ü", "漢字", "0"]]);
  expect(fromText(toText(cells))).toEqual(cells);
  expect(cells[4]).toBe(0);
  expect(hashOf("0")).not.toBe(0);
  // The published value of FNV-1a for two bytes, `a` and 0.
  expect(hashOf("a")).toBe(0x2b24d044);
});
