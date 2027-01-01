import { limits } from "@z8x/core/limits";
import { PermanentError, TemporaryError } from "@z8x/core/node-format";
import { beforeEach, describe, expect, test } from "vitest";
import { FakeGoogle, refusal } from "./fake-google";
import { act, look, RESOURCE, SHEET } from "./setup";

let google: FakeGoogle;
let rows: string[][];
beforeEach(() => {
  rows = [
    ["Name", "City", "Status"],
    ["Asha", "Pune", "New"],
    ["Ravi", "Delhi", "Called"],
    ["Mina", "Pune", "New"],
  ];
  google = new FakeGoogle({ [SHEET]: [{ rows }] });
});

const one = { all: {} };

/** Looks, changes the tab, and looks again. */
async function between(change: () => void, watchers: object = one) {
  const { snapshot } = await look(google, watchers as never);
  change();
  return look(google, watchers as never, snapshot);
}

test("the first look starts nothing, and a quiet tab gives the same snapshot", async () => {
  const first = await look(google, one);
  expect(first.found).toEqual({});
  const second = await look(google, one, first.snapshot);
  expect(second.found).toEqual({});
  expect(second.snapshot).toEqual(first.snapshot);
  expect(JSON.stringify(first.snapshot)).not.toContain("Asha");
});

test("what was kept before numbers were read plainly starts nothing", async () => {
  const { snapshot } = await look(google, one);
  const { tabs } = snapshot as { tabs: object };
  rows[1] = ["Asha", "Pune", "Called"];
  const { found, snapshot: next } = await look(google, one, { tabs });
  expect(found).toEqual({});
  rows[2] = ["Ravi", "Delhi", "Paid"];
  expect((await look(google, one, next)).found).toEqual({
    all: ["changed 3 Status"],
  });
});

test("gives a row that is new, and one that changed with its columns", async () => {
  const { found, items, changes } = await between(() => {
    rows[1] = ["Asha", "Pune", "Called"];
    rows.push(["Tara", "", "New"]);
  });
  expect(found).toEqual({ all: ["changed 2 Status", "added 5"] });
  expect(items[1]).toEqual({
    rowNumber: 5,
    row: { Name: "Tara", City: "", Status: "New" },
    change: "added",
    changedColumns: [],
  });
  expect(changes).toEqual([
    { resource: RESOURCE, place: "0:2:2", value: "Called" },
    { resource: RESOURCE, place: "0:5:0", value: "Tara" },
    { resource: RESOURCE, place: "0:5:2", value: "New" },
  ]);
});

test("each trigger gets only what it asked for", async () => {
  const { found } = await between(
    () => {
      rows[1] = ["Asha", "Mumbai", "New"];
      rows[2] = ["Ravi", "Delhi", "Paid"];
      rows.push(["Tara", "Goa", "New"]);
    },
    {
      added: { on: "added" },
      changed: { on: "changed" },
      status: { on: "changed", columns: ["status"] },
      both: { columns: ["Status"] },
    },
  );
  expect(found).toEqual({
    added: ["added 5"],
    changed: ["changed 2 City", "changed 3 Status"],
    status: ["changed 3 Status"],
    both: ["changed 3 Status", "added 5"],
  });
});

describe("rows that only move", () => {
  test("a row in the middle does not make the rows below it changed", async () => {
    const { found } = await between(() =>
      rows.splice(2, 0, ["Tara", "Goa", "New"]),
    );
    expect(found).toEqual({ all: ["added 3"] });
  });

  test("sorting, deleting and an empty row start nothing", async () => {
    const { found, snapshot } = await between(() => {
      rows.splice(1, 3, ...rows.slice(1).reverse());
      rows.splice(2, 0, ["", "", ""]);
    });
    expect(found).toEqual({});
    rows.splice(1, 1);
    expect((await look(google, one, snapshot)).found).toEqual({});
  });

  test("a row that changed, and was then sorted to another place", async () => {
    for (const row of rows) row.push(row === rows[0] ? "Phone" : `9${row[0]}`);
    const { found } = await between(() => {
      const [asha] = rows.splice(1, 1);
      rows.push(["Asha", "Pune", "Called", asha?.[3] ?? ""]);
    });
    expect(found).toEqual({ all: ["changed 4 Status"] });
  });

  test("equal rows: one more is one new row", async () => {
    rows.push(["", "", "New"], ["", "", "New"], ["Last", "", ""]);
    const { found } = await between(() => rows.splice(5, 0, ["", "", "New"]));
    expect(found.all).toHaveLength(1);
    expect(found.all?.[0]).toMatch(/^added/);
  });
});

test("a row that was replaced by another one is new", async () => {
  const { found } = await between(() => {
    rows[3] = ["Tara", "Goa", "Called"];
  });
  expect(found).toEqual({ all: ["added 4"] });
});

test("a changed row beside a new one are told apart", async () => {
  const { found } = await between(() => {
    rows[2] = ["Ravi", "Delhi", "Paid"];
    rows.splice(3, 0, ["Tara", "Goa", "New"]);
  });
  expect(found).toEqual({ all: ["changed 3 Status", "added 4"] });
});

test("a row that is emptied starts nothing, and one written into its place does", async () => {
  const { found, snapshot } = await between(() => {
    rows[2] = ["", "", ""];
  });
  expect(found).toEqual({});
  rows[2] = ["Tara", "Goa", "New"];
  expect((await look(google, one, snapshot)).found).toEqual({
    all: ["added 3"],
  });
});

test("a column that is added, renamed, moved or deleted starts nothing", async () => {
  const { found, snapshot } = await between(() => {
    for (const row of rows) {
      const [name = "", city = "", status = ""] = row;
      const isNames = row === rows[0];
      // City is renamed, a new column comes last, and Status goes first.
      row.splice(
        0,
        3,
        status,
        isNames ? "Town" : city,
        name,
        isNames ? "Note" : "typed",
      );
    }
  });
  expect(found).toEqual({});
  for (const row of rows) row.shift();
  const next = await look(google, one, snapshot);
  expect(next.found).toEqual({});
  // From now on the new column counts.
  (rows[1] as string[])[2] = "another note";
  expect((await look(google, one, next.snapshot)).found).toEqual({
    all: ["changed 2 Note"],
  });
});

test("a tab that is emptied and written anew starts only its new rows", async () => {
  const written = [...rows];
  const { found, snapshot } = await between(() => rows.splice(0));
  expect(found).toEqual({});
  rows.push(...written, ["Tara", "Goa", "New"]);
  expect((await look(google, one, snapshot)).found).toEqual({
    all: ["added 5"],
  });
});

test("ten triggers on five tabs take one request", async () => {
  const tabs = Array.from({ length: 5 }, (_, sheetId) => ({
    sheetId,
    title: `Tab ${sheetId}`,
    rows: [["Name"], [`first of ${sheetId}`]],
  }));
  google.put(SHEET, ...tabs);
  const watchers = Object.fromEntries(
    Array.from({ length: 10 }, (_, n) => [`t${n}`, { sheetId: n % 5 }]),
  );
  const { found } = await between(() => {
    google.taken();
    tabs[3]?.rows.push(["new"]);
  }, watchers);
  expect(found).toEqual({ t3: ["added 3"], t8: ["added 3"] });
  expect(google.taken()).toEqual(["read"]);
});

test("a trigger on another tab begins with what is there", async () => {
  const other = [["Bill"], ["1"]];
  google.put(SHEET, { rows }, { sheetId: 7, title: "Bills", rows: other });
  const { snapshot } = await look(google, one);
  rows.push(["Tara", "", ""]);
  const both = { all: {}, bills: { sheetId: 7 } };
  const second = await look(google, both, snapshot);
  expect(second.found).toEqual({ all: ["added 5"] });
  other.push(["2"]);
  expect((await look(google, both, second.snapshot)).found).toEqual({
    bills: ["added 3"],
  });
  // A tab that nobody watches any more is forgotten.
  const alone = await look(google, one, second.snapshot);
  expect(Object.keys((alone.snapshot as { tabs: object }).tabs)).toEqual(["0"]);
});

describe("problems of one tab do not stop the others", () => {
  test("a tab that was deleted", async () => {
    google.put(SHEET, { rows }, { sheetId: 7, title: "Bills", rows: [["No"]] });
    const { found, problem } = await between(
      () => {
        google.put(SHEET, { rows });
        rows.push(["Tara", "", ""]);
      },
      { all: {}, bills: { sheetId: 7 } },
    );
    expect(found).toEqual({ all: ["added 5"] });
    expect(problem).toBe(
      "The tab “Bills” no longer exists. Choose another one.",
    );
    await expect(look(google, { bills: { sheetId: 7 } })).rejects.toThrow(
      PermanentError,
    );
  });

  test("a tab that was deleted keeps its name, and can be brought back", async () => {
    const both = { all: {}, bills: { sheetId: 7 } };
    const bills = { sheetId: 7, title: "Bills", rows: [["No"], ["1"]] };
    google.put(SHEET, { rows }, bills);
    let { snapshot } = await look(google, both);
    google.put(SHEET, { rows });
    for (let n = 0; n < 2; n++) {
      const later = await look(google, both, snapshot);
      expect(later.problem).toContain("“Bills” no longer exists");
      snapshot = later.snapshot;
    }
    google.put(SHEET, { rows }, { ...bills, rows: [["No"], ["1"], ["2"]] });
    const { found, problem } = await look(google, both, snapshot);
    expect(problem).toBeUndefined();
    expect(found).toEqual({ bills: ["added 3"] });
  });

  test("a watched column that was renamed", async () => {
    const { found, problem } = await between(
      () => {
        (rows[0] as string[])[2] = "State";
        rows.push(["Tara", "", ""]);
      },
      { status: { columns: ["Status"] } },
    );
    expect(found).toEqual({ status: ["added 5"] });
    expect(problem).toBe("The tab “Leads” has no column “Status”.");
  });

  test("a tab whose first row is empty", async () => {
    rows[0] = [];
    const { problem } = await look(google, one);
    expect(problem).toBe(
      "The tab “Leads” must name the columns in row 1, its heading row.",
    );
  });

  test("a new tab with too many cells", async () => {
    const wide = Array.from({ length: 20 }, (_, n) => `C${n}`);
    const large = Array.from({ length: 10_001 }, () => wide);
    google.put(SHEET, { rows }, { sheetId: 7, title: "Archive", rows: large });
    const { snapshot } = await look(google, one);
    rows.push(["Tara", "", ""]);
    const { found, problem } = await look(
      google,
      { all: {}, archive: { sheetId: 7 } },
      snapshot,
    );
    expect(found).toEqual({ all: ["added 5"] });
    expect(problem).toContain("200,000 cells");
    // Alone it is not one too many.
    await look(google, { archive: { sheetId: 7 } });
    large.push(wide);
    await expect(look(google, { archive: { sheetId: 7 } })).rejects.toThrow(
      "The tab “Archive” has 200,020 cells, and a trigger can watch at most 200,000. Move old rows to another tab.",
    );
  });
});

test("a refusal by Google itself is passed on", async () => {
  google.intercept = () => refusal(400, "Something else");
  await expect(look(google, one)).rejects.toThrow("Something else");
});

test("200,000 cells with long texts are read in parts of about 2 MB, and compared in time", async () => {
  const long = "Lorem ipsum dolor sit amet, ".repeat(3);
  const many = Array.from(
    { length: limits.watchedCellsPerSpreadsheet / 10 - 1 },
    (_, n) =>
      Array.from({ length: 10 }, (_, column) => `${n}-${column} ${long}`),
  );
  const names = Array.from({ length: 10 }, (_, n) => `Column ${n}`);
  google.put(SHEET, { rows: [names, ...many] });
  const { snapshot } = await look(google, one);
  expect(JSON.stringify(snapshot).length).toBeLessThan(1_200_000);
  google.taken();

  const tab = google.tab(SHEET);
  (tab.rows[15_000] as string[])[4] = "changed";
  tab.rows.splice(
    500,
    0,
    names.map(() => "new"),
  );
  const sizes: number[] = [];
  google.afterwards = ({ what, request }) => {
    if (what !== "read") return;
    const { dataFilters } = request.body as {
      dataFilters: {
        gridRange: { startRowIndex: number; endRowIndex?: number };
      }[];
    };
    const { startRowIndex, endRowIndex } = dataFilters[0]?.gridRange ?? {};
    const part = tab.rows.slice(startRowIndex, endRowIndex);
    sizes.push(JSON.stringify(part).length);
  };
  const before = performance.now();
  const { found } = await look(google, one, snapshot);
  expect(performance.now() - before).toBeLessThan(5_000);
  expect(found).toEqual({ all: ["added 501", "changed 15002 Column 4"] });

  const megabytes = JSON.stringify(tab.rows).length / 1e6;
  expect(megabytes).toBeGreaterThan(15);
  expect(Math.max(...sizes)).toBeLessThan(2_200_000);
  // The size of the tab is asked for once.
  expect(google.taken().length).toBeLessThanOrEqual(megabytes / 2 + 3);
});

test("a tab with more text than a look can read says so", async () => {
  const text = "x".repeat(40_000);
  google.put(SHEET, {
    rows: [["Text"], ...Array.from({ length: 1_500 }, () => [text])],
  });
  await expect(look(google, one)).rejects.toThrow("too much text to watch");
  expect(google.taken().length).toBeLessThanOrEqual(21);
});

test("rows that move while a large tab is read are looked at again later", async () => {
  const text = "text ".repeat(100);
  google.put(SHEET, {
    rows: [
      ["Text"],
      ...Array.from({ length: 12_000 }, (_, n) => [`${n} ${text}`]),
    ],
  });
  const { snapshot } = await look(google, one);
  let reads = 0;
  google.afterwards = ({ what }) => {
    if (what === "read" && ++reads === 1) google.tab(SHEET).rows.splice(5, 1);
  };
  await expect(look(google, one, snapshot)).rejects.toThrow(TemporaryError);
});

describe("rows that were deleted", () => {
  const gone = { gone: { on: "deleted" } };

  test("each one is found, and nothing of it is known but its place", async () => {
    const { found, items } = await between(
      () => {
        rows.splice(1, 1);
        rows[1] = ["", "", ""];
        rows.push(["Tara", "Goa", "New"]);
      },
      { ...gone, all: {} },
    );
    expect(found).toEqual({
      gone: ["deleted 2 ", "deleted 3 "],
      all: ["added 4"],
    });
    expect(items[0]).toEqual({
      rowNumber: 2,
      row: { Name: "", City: "", Status: "" },
      change: "deleted",
      changedColumns: [],
    });
  });

  test("one trigger can start for rows that are new, changed and deleted", async () => {
    const { found } = await between(
      () => {
        rows.splice(1, 1);
        (rows[1] as string[])[2] = "Won";
        (rows[2] as string[])[1] = "Pune";
        rows.push(["Tara", "Goa", "New"]);
      },
      { any: { on: "any", columns: ["Status"] } },
    );
    expect(found).toEqual({
      any: ["changed 2 Status", "added 4", "deleted 2 "],
    });
  });

  test("sorting and changing rows deletes none, and emptying the tab all", async () => {
    const { found, snapshot } = await between(() => {
      rows.splice(1, 3, ...rows.slice(1).reverse());
      rows[1] = ["Mina", "Goa", "New"];
    }, gone);
    expect(found).toEqual({});
    rows.splice(1);
    expect((await look(google, gone as never, snapshot)).found).toEqual({
      gone: ["deleted 2 ", "deleted 3 ", "deleted 4 "],
    });
  });

  test("a tab whose names are gone as well has lost none", async () => {
    const { found } = await between(() => rows.splice(0), gone);
    expect(found).toEqual({});
  });

  test("the row that Delete Row deletes is known by what was in it", async () => {
    const { snapshot } = await look(google, gone as never);
    const { changed } = await act(google, "delete", {
      deleteConditions: [
        { column: "Name", operator: "equals", compareTo: "Ravi" },
      ],
    });
    const { changes } = await look(google, gone as never, snapshot);
    expect(changes.map(({ place, value }) => [place, value])).toEqual(
      Object.entries(changed),
    );
  });
});

test("two triggers can look for the names in different rows", async () => {
  rows.unshift(["Our leads"], []);
  const watchers = { third: { headingRow: 3 }, first: { headingRow: 1 } };
  const { snapshot, found } = await look(google, watchers);
  expect(found).toEqual({});
  rows[3] = ["Asha", "Pune", "Called"];
  rows.push(["Tara", "Goa", "New"]);
  const next = await look(google, watchers, snapshot);
  expect(next.found).toMatchObject({ third: ["changed 4 Status", "added 7"] });
  expect(next.items).toContainEqual(
    expect.objectContaining({
      rowNumber: 7,
      row: { Name: "Tara", City: "Goa", Status: "New" },
    }),
  );
  // Both know a cell by the same place.
  expect(next.changes).toContainEqual({
    resource: RESOURCE,
    place: "0:7:0",
    value: "Tara",
  });
  expect((await look(google, watchers, next.snapshot)).found).toEqual({});

  rows.splice(4, 1);
  const deleted = { third: { headingRow: 3, on: "deleted" } };
  expect((await look(google, deleted, next.snapshot)).found).toEqual({
    third: [expect.stringContaining("deleted 5")],
  });
});
