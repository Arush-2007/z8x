import { expect, test } from "vitest";
import { fieldsIn, whyNotReferable } from "./given-fields";

test("finds the questions of a form, with what was answered", () => {
  expect(
    fieldsIn([
      { responses: { "Phone no.": "98", Cars: ["Swift"] } },
      { responses: { "Phone no.": "11", Name: "Asha" } },
    ]),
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
  const [email] = fieldsIn([{ email: "" }, { email: "asha@example.com" }]);
  expect(email?.example).toBe("asha@example.com");
});

test("an example is one line, and only the beginning of a long text", () => {
  const [text] = fieldsIn([{ text: `a\n  b ${"x".repeat(5_000)}` }]);
  expect(text?.example).toMatch(/^a b x{496}…$/);
});

test("never gives more than a person could look through", () => {
  const wide = Object.fromEntries(
    Array.from({ length: 1_000 }, (_, n) => [`field ${n}`, n]),
  );
  expect(fieldsIn([wide])).toHaveLength(300);
  const deep = JSON.parse(`${'{"a":'.repeat(50)}1${"}".repeat(50)}`);
  expect(fieldsIn([deep])).toHaveLength(6);
});

test("says which names no reference can hold", () => {
  expect(whyNotReferable("responses.Phone no.")).toBeNull();
  expect(whyNotReferable("responses.Age < 18?")).toMatch("< or >");
  expect(whyNotReferable("responses.Name ")).toMatch("ends with a space");
});
