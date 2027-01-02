import { expect, test } from "vitest";
import { seenAfter } from "./seen-form";

const name = { id: "1a", title: "Name" };
const city = { id: "2b", title: "City" };
const seen = { form: "Test drive", questions: [name, city], connectionId: "a" };

test("another look keeps the ids, takes new titles and marks what was deleted", () => {
  const renamed = { id: "1a", title: "Full name" };
  const found = { name: "Test drive 2", questions: [renamed] };
  const next = seenAfter(seen, found, "b");
  expect(next).toEqual({
    form: "Test drive 2",
    questions: [renamed, { ...city, isGone: true }],
    connectionId: "b",
  });
  // It stays known, and is no longer marked once it is back.
  expect(seenAfter(next, found, "b")).toEqual(next);
  const back = { name: "Test drive 2", questions: [renamed, city] };
  expect(seenAfter(next, back, "b").questions).toEqual([renamed, city]);
});

test("the first look has nothing that was deleted", () => {
  const found = { name: "Test drive", questions: [name] };
  expect(seenAfter(null, found, "a").questions).toEqual([name]);
});
