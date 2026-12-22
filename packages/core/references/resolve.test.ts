import { expect, test } from "vitest";
import { ANSWER_LOST, type ItemOrigin } from "../contracts";
import { withStepNames } from "./reference";
import {
  type ReferenceSource,
  resolveSettings,
  type StepOutput,
} from "./resolve";

const people = [{ name: "Asha" }, { name: "Ben" }, { name: "Chitra" }];

/** The items a trigger gives come from no earlier item. */
const first = (...items: StepOutput["items"][number][]): StepOutput => ({
  items,
  origins: items.map(() => []),
});

/** Items made from items of an earlier step, given by their places there. */
const from = (step: string, ...places: number[]): StepOutput => ({
  items: places.map((place) => ({ from: place })),
  origins: places.map((place) => [[step, place]]),
});

function resolve(
  text: string,
  item: ItemOrigin,
  outputs: Record<string, StepOutput>,
  inputs: ReferenceSource["inputs"] = {},
) {
  const source = { outputs: new Map(Object.entries(outputs)), inputs };
  return resolveSettings({}, { text }, item, source).text;
}

test("a filtered list keeps each item matched to its row", () => {
  const outputs = { find: first(...people), filter: from("find", 0, 2) };

  expect(resolve("@<find.name>@", ["filter", 0], outputs)).toBe("Asha");
  expect(resolve("@<find.name>@", ["filter", 1], outputs)).toBe("Chitra");
});

test("a reordered list keeps each item matched to its row", () => {
  const outputs = {
    find: first(...people),
    sort: from("find", 2, 0, 1),
    filter: from("sort", 0, 2),
    send: from("filter", 1, 0),
  };

  expect(resolve("@<find.name>@", ["send", 0], outputs)).toBe("Ben");
  expect(resolve("@<find.name>@", ["send", 1], outputs)).toBe("Chitra");
});

test("one item that became several is found from each of them", () => {
  const outputs = { find: first(...people), orders: from("find", 1, 1, 2) };

  expect(resolve("@<find.name>@", ["orders", 0], outputs)).toBe("Ben");
  expect(resolve("@<find.name>@", ["orders", 1], outputs)).toBe("Ben");
});

test("combined items have no single match", () => {
  const outputs: Record<string, StepOutput> = {
    find: first(...people),
    combine: {
      items: [{ text: "Asha, Ben" }],
      origins: [
        [
          ["find", 0],
          ["find", 1],
        ],
      ],
    },
    send: from("combine", 0),
  };

  expect(() => resolve("@<find.name>@", ["send", 0], outputs)).toThrow(
    "made from 2 items",
  );
  expect(resolve("@<combine.text>@", ["send", 0], outputs)).toBe("Asha, Ben");
});

test("a step that gave one item matches every item, even combined ones", () => {
  const outputs: Record<string, StepOutput> = {
    form: first({ city: "Pune" }),
    find: { ...first(...people), origins: people.map(() => [["form", 0]]) },
    combine: {
      items: [{}],
      origins: [people.map((_, place) => ["find", place] as const)],
    },
  };

  expect(resolve("@<form.city>@", ["find", 2], outputs)).toBe("Pune");
  expect(resolve("@<form.city>@", ["combine", 0], outputs)).toBe("Pune");
});

test("lines that join again still lead to the same item", () => {
  const outputs: Record<string, StepOutput> = {
    find: first(...people),
    left: from("find", 0, 1, 2),
    right: from("find", 2, 1, 0),
    join: {
      items: [{}],
      origins: [
        [
          ["left", 0],
          ["right", 2],
        ],
      ],
    },
  };

  expect(resolve("@<find.name>@", ["join", 0], outputs)).toBe("Asha");
});

test("a step that did not run for this item is an error, not an empty text", () => {
  expect(() =>
    resolve("@<other.name>@", ["find", 0], { find: first(...people) }),
  ).toThrow("gave nothing that leads to this item");
});

test("a very long workflow does not run out of stack", () => {
  const outputs: Record<string, StepOutput> = { step0: first(...people) };
  for (let i = 1; i <= 20_000; i++) {
    outputs[`step${i}`] = from(`step${i - 1}`, 0, 1, 2);
  }
  expect(resolve("@<step0.name>@", ["step20000", 1], outputs)).toBe("Ben");
});

test("values become text inside any setting", () => {
  const source: ReferenceSource = {
    outputs: new Map([
      ["http", first({ status: 200, data: { tags: ["a", "b"], none: null } })],
    ]),
    inputs: { deadline: "2027-01-31" },
  };
  const settings = {
    body: '{"status":@<http.status>@,"tags":@<http.data.tags>@}',
    rows: [{ value: "@< http.data.tags.1 >@ by @<inputs.deadline>@" }],
    missing: "[@<http.data.none>@@<http.nope.gone>@]",
    count: 3,
  };

  expect(resolveSettings({}, settings, ["http", 0], source)).toEqual({
    body: '{"status":200,"tags":["a","b"]}',
    rows: [{ value: "b by 2027-01-31" }],
    missing: "[]",
    count: 3,
  });
});

test("field names may contain dots, and built-in names are not fields", () => {
  const outputs = {
    sheet: first({ "S. No.": 7, a: { b: "nested" }, "a.b": "dotted" }),
  };

  expect(resolve("@<sheet.S. No.>@", ["sheet", 0], outputs)).toBe("7");
  expect(resolve("@<sheet.a.b>@", ["sheet", 0], outputs)).toBe("dotted");
  expect(resolve("@<sheet.constructor.name>@", ["sheet", 0], outputs)).toBe("");
});

test("a reference inside a value is not filled in", () => {
  const outputs = {
    form: first({ note: "@<secret.key>@ $&" }),
    secret: first({ key: "hidden" }),
  };
  expect(resolve("@<form.note>@", ["form", 0], outputs)).toBe(
    "@<secret.key>@ $&",
  );
});

test("a setting that is never filled in reaches the node as it was written", () => {
  const source: ReferenceSource = {
    outputs: new Map([["x", first({ v: "1+1" })]]),
    inputs: {},
  };
  const settings = { formula: "2 * @<x.v>@", v: "@<x.v>@" };

  expect(
    resolveSettings({ neverFilled: ["formula"] }, settings, ["x", 0], source),
  ).toEqual({ formula: "2 * @<x.v>@", v: "1+1" });
});

test("people see step names instead of ids", () => {
  const names: Record<string, string> = { s1: "Find rows" };
  expect(withStepNames("Hi @<s1.name>@ @<s2.x>@", (id) => names[id])).toBe(
    "Hi @<Find rows.name>@ @<s2.x>@",
  );
});

test("what an app answered is not known when a person said that it arrived", () => {
  const outputs: Record<string, StepOutput> = {
    find: first(...people),
    send: {
      items: [{ id: 7 }, { [ANSWER_LOST]: true }],
      origins: [[["find", 0]], [["find", 1]]],
    },
  };

  expect(resolve("@<send.id>@", ["send", 0], outputs)).toBe("7");
  // Earlier values are still there for its item.
  expect(resolve("@<find.name>@", ["send", 1], outputs)).toBe("Ben");
  for (const text of ["@<send.id>@", "@<send>@", "Sent as @<send.id>@"]) {
    expect(() => resolve(text, ["send", 1], outputs)).toThrow(
      "A person said that it arrived, but what the app answered is not known",
    );
  }
});
