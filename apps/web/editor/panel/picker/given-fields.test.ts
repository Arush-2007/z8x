import { expect, test } from "vitest";
import { fieldsIn, whyNotReferable } from "./given-fields";

test("finds the questions of a form, with what was answered", () => {
  expect(
    fieldsIn([
      { responses: { "Phone no.": "98", Cars: ["Swift"] } },
      { responses: { "Phone no.": "11", Name: "Asha" } },
    ]).fields,
  ).toEqual([
    {
      path: "responses",
      name: "responses",
      example: '{"Phone no.":"98","Cars":["Swift"]}',
    },
    { path: "responses.Phone no.", name: "Phone no.", example: "98" },
    { path: "responses.Cars", name: "Cars", example: '["Swift"]' },
    { path: "responses.Cars.0", name: "0", example: "Swift" },
    // Only an older run gave it.
    { path: "responses.Name", name: "Name", example: "Asha" },
  ]);
});

test("shows the last example that was not empty", () => {
  const [email] = fieldsIn([
    { email: "" },
    { email: "asha@example.com" },
  ]).fields;
  expect(email?.example).toBe("asha@example.com");
});

test("an example is one line, and only the beginning of a long text", () => {
  const [text] = fieldsIn([{ text: `a\n  b ${"x".repeat(5_000)}` }]).fields;
  expect(text?.example).toMatch(/^a b x{496}…$/);
});

test("never gives more than a person could look through", () => {
  const wide = Object.fromEntries(
    Array.from({ length: 1_000 }, (_, n) => [`field ${n}`, n]),
  );
  expect(fieldsIn([wide]).fields).toHaveLength(300);
  const deep = JSON.parse(`${'{"a":'.repeat(50)}1${"}".repeat(50)}`);
  expect(fieldsIn([deep]).fields).toHaveLength(6);
});

test("says where more may be than it lists", () => {
  const openIn = (...items: Parameters<typeof fieldsIn>[0]) => {
    const { fields, isCut = false } = fieldsIn(items);
    return [isCut, ...fields.flatMap((one) => (one.isOpen ? one.path : []))];
  };
  const wide = Object.fromEntries(
    Array.from({ length: 1_000 }, (_, n) => [`field ${n}`, n]),
  );
  expect(openIn({ body: { a: 1 }, status: 200 })).toEqual([false]);
  expect(openIn(wide)).toEqual([true]);
  expect(openIn({ body: wide })).toEqual([false, "body"]);
  expect(openIn({ body: wide, status: 200 })).toEqual([true, "body"]);
  expect(openIn(JSON.parse(`${'{"a":'.repeat(7)}1${"}".repeat(7)}`))).toEqual([
    false,
    "a.a.a.a.a.a",
  ]);
  // Nothing was in the list yet, or only the last time.
  expect(openIn({ rows: [] }, { rows: [] })).toEqual([false, "rows"]);
  expect(openIn({ rows: [] }, { rows: [{ a: 1 }] })).toEqual([false]);
});

test("says which names no reference can hold", () => {
  expect(whyNotReferable("responses.Phone no.")).toBeNull();
  expect(whyNotReferable("responses.Age < 18?")).toMatch("< or >");
  expect(whyNotReferable("responses.Name ")).toMatch("ends with a space");
});
