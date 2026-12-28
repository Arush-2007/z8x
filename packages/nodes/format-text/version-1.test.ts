import {
  inputItems,
  type NodeTools,
  PermanentError,
} from "@z8x/core/node-format";
import { describe, expect, test } from "vitest";
import formatText from "./version-1";

async function format(...settings: object[]) {
  const result = await formatText.run?.({
    items: inputItems(
      settings.map((each, at) => ({
        input: formatText.input.parse(each),
        key: `${at}`,
      })),
    ),
    connection: null,
    tools: { timeZone: "Asia/Kolkata" } as NodeTools,
    resumed: null,
  });
  return result && "items" in result ? result.items : [];
}

/** The text that one change makes. */
async function make(change: string, text: string, more = {}) {
  const [item] = await format({ text, change, ...more });
  if (!item || "error" in item) throw item?.error;
  return item.data.text;
}

test("changes the text of every item", async () => {
  expect(
    await format({ text: " Hello ", change: "upper" }, { text: "Bye" }),
  ).toEqual([
    { data: { text: " HELLO " }, from: [0], branch: null },
    { data: { text: "Bye" }, from: [1], branch: null },
  ]);
});

test.each([
  ["none", " a B ", " a B "],
  ["lower", "ÀB", "àb"],
  ["trim", "\n a  b ", "a  b"],
  ["words", "RAVI o'neil-SHARMA 2nd", "Ravi O'neil-Sharma 2nd"],
  ["words", "राहुल élan", "राहुल Élan"],
  ["sentence", " hello Asha. bye", " Hello Asha. bye"],
  ["one-line", " a\r\n\n b\t c ", "a b c"],
  ["digits", "+91 98765-43210", "919876543210"],
  [
    "email",
    "Asha <asha.k+1@mail.example.co.in>, bye",
    "asha.k+1@mail.example.co.in",
  ],
  ["email", "Write to mailto:a@b.com.", "a@b.com"],
  ["email", "me@home or @asha", ""],
  ["email", "o'neil@example.com", "o'neil@example.com"],
  ["email", "o’neil@example.com", "o’neil@example.com"],
  ["email", "'a@b.com' or a@b.com's", "a@b.com"],
  ["email", "mailto:a@b.com?subject=Hi", "a@b.com"],
  ["email", "a@b..com", ""],
  ["email", "https://medium.com/@ravi.kumar/post, me@x.com", "me@x.com"],
  ["link", "See (https://a.b/c?d=1&e=(2)). Bye", "https://a.b/c?d=1&e=(2"],
  ["link", "HTTP://A.b, then https://c.d", "HTTP://A.b"],
  ["link", "a.b/c", ""],
  ["number", "Total: ₹1,20,000.50 only", "120000.50"],
  ["number", "-5 degrees", "-5"],
  ["number", "order-5, 6", "6"],
  ["number", "1, 2 and 3", "1"],
  ["number", "none", ""],
  ["number", "Rooms 12,14 and 15", "12"],
  ["number", "1,00,00,000 or 120,000", "10000000"],
  ["number", "3,45", "3"],
  ["number", "Rs500", "500"],
  ["number", "inr1,20,000.50", "120000.50"],
  ["number", "USD20", "20"],
  ["number", "Cars500", ""],
])("%s: %j becomes %j", async (change, text, result) => {
  expect(await make(change, text)).toBe(result);
});

describe("find and replace", () => {
  test("takes both texts as they are", async () => {
    const how = { find: ".", replaceWith: "$&" };
    expect(await make("replace", "a.b.c", how)).toBe("a$&b$&c");
    expect(await make("replace", "a.b.c", { find: "." })).toBe("abc");
  });

  test("needs something to find", () => {
    const { error } = formatText.input.safeParse({
      text: "a",
      change: "replace",
    });
    expect(error?.issues).toMatchObject([
      { path: ["find"], message: "Write the text to find" },
    ]);
  });

  test("does not fill the memory of the worker", async () => {
    const text = "a".repeat(1_000_000);
    const [item] = await format({
      text,
      change: "replace",
      find: "a",
      replaceWith: text,
    });
    expect(item).toMatchObject({ error: expect.any(PermanentError) });
  });
});

describe("characters to leave out", () => {
  const all = {
    noSpaces: true,
    noHyphens: true,
    noDots: true,
    noSlashes: true,
  };

  test("go together with another change", async () => {
    expect(await make("lower", " RJ-14 AB 1234 ", all)).toBe("rj14ab1234");
    expect(await make("none", "a – b‑c.d/e\\f\n(g)", all)).toBe("abcdef(g)");
    expect(
      await make("none", "+91 (98) 7]\\^", { noCharacters: "()+]^" }),
    ).toBe("91 98 7\\");
  });

  test("are still there for the change itself", async () => {
    expect(await make("words", "asha rao", all)).toBe("AshaRao");
    expect(await make("email", "to asha.k@example.com now", all)).toBe(
      "ashak@examplecom",
    );
    const how = { find: "a b", replaceWith: "c d", ...all };
    expect(await make("replace", "a b", how)).toBe("cd");
  });

  test("do not count for the longest length", async () => {
    expect(await make("shorten", "a b c d", { ...all, most: 4 })).toBe("abcd");
  });

  test("an empty rest gets the other text", async () => {
    expect(await make("none", " - ", { ...all, ifEmpty: "x" })).toBe("x");
  });
});

describe("the format of a date", () => {
  test.each([
    ["d/m/yyyy", "31/1/2026"],
    ["dd/mm/yyyy", "31/01/2026"],
    ["dd-mm-yyyy", "31-01-2026"],
    ["yyyy-mm-dd", "2026-01-31"],
    ["d month yyyy", "31 January 2026"],
    ["d mon yyyy", "31 Jan 2026"],
    ["mm/dd/yyyy", "01/31/2026"],
  ])("%s", async (dateFormat, result) => {
    expect(await make("date", "31 January 2026", { dateFormat })).toBe(result);
  });

  test.each([
    "31 January 2026",
    " 31  JANUARY  2026 ",
    "31january2026",
    "31st Jan, 2026",
    "Jan 31, 2026",
    "31-Jan-2026",
    "2026-01-31",
    "2026/1/31",
    "31/1/2026",
    "31.01.2026",
    "31 - 01 - 2026",
    "31 01 2026",
    "31/01/2026 14:30",
    // Already the next day in Kolkata.
    "2026-01-30T20:00:00Z",
  ])("reads %j", async (text) => {
    expect(await make("date", text)).toBe("31/1/2026");
  });

  test("takes the day or the month first, as the person says", async () => {
    const dateFormat = "d mon yyyy";
    expect(await make("date", "02/03/2026", { dateFormat })).toBe("2 Mar 2026");
    const how = { dateFormat, dateOrder: "month-first" };
    expect(await make("date", "02/03/2026", how)).toBe("3 Feb 2026");
    // Nobody can take the two apart in this one.
    expect(await make("date", "2026-03-02", how)).toBe("2 Mar 2026");
  });

  test.each(["soon", "31/02/2026", "13/31/2026", "1/2/26", "31/1-2026", "5"])(
    "says that %j is no date",
    async (text) => {
      await expect(make("date", text)).rejects.toThrow(
        `“${text}” is not a date that can be read`,
      );
    },
  );

  test("leaves nothing out, and an empty one gets the other text", async () => {
    const how = { noSlashes: true, ifEmpty: "no date" };
    expect(await make("date", "31 Jan 2026", how)).toBe("31/1/2026");
    expect(await make("date", " ", how)).toBe("no date");
  });
});

test("shortens to characters as people count them", async () => {
  expect(await make("shorten", "Hello", { most: "5" })).toBe("Hello");
  expect(await make("shorten", "Hello you", { most: 7 })).toBe("Hello…");
  expect(await make("shorten", "👩‍👩‍👧👩‍👩‍👧👩‍👩‍👧", { most: 2 })).toBe(
    "👩‍👩‍👧…",
  );
  expect(await make("shorten", "ab", { most: 1 })).toBe("…");
});

test("has another text for an empty result", async () => {
  const ifEmpty = "friend";
  expect(await make("none", " ", { ifEmpty })).toBe("friend");
  expect(await make("email", "no address", { ifEmpty })).toBe("friend");
  expect(await make("none", "Asha", { ifEmpty })).toBe("Asha");
});

test("a long text from a stranger does not hold up the worker", async () => {
  const startedAt = performance.now();
  for (const part of [
    "a",
    "1",
    "1,",
    "@",
    "a@b.",
    ".",
    " ",
    "https://",
    "-",
    "'",
  ]) {
    const text = part.repeat(200_000);
    for (const change of [
      "words",
      "sentence",
      "one-line",
      "email",
      "link",
      "number",
      "digits",
      "shorten",
      "none",
    ]) {
      await make(change, text, { noSpaces: true, noCharacters: "a" });
    }
    await make("date", text).catch(() => null);
  }
  expect(performance.now() - startedAt).toBeLessThan(10_000);
});
