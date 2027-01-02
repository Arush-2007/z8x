import { expect, test } from "vitest";
import type { DescribedSchema } from "../node-format/field";
import { titleOfField, withTitles } from "./given-names";

const output: DescribedSchema = {
  properties: {
    form: { title: "Form title" },
    answers: {
      title: "All answers",
      namesFrom: "seen.questions",
      titlesIn: "questions",
    },
    questions: { title: "Questions" },
  },
};

test("a record of ids is read with its titles, in their order", () => {
  const item = {
    form: "Test drive",
    answers: { "1a": "Asha", "3c": ["Swift"], "9z": "left over" },
    questions: [
      { id: "3c", title: "Cars" },
      { id: "1a", title: "Name" },
      { id: "5e", title: "Not there" },
    ],
  };
  const read = withTitles(item, output);
  expect(read).toEqual({
    form: "Test drive",
    answers: { Cars: ["Swift"], Name: "Asha", "9z": "left over" },
  });
  expect(Object.keys(read.answers ?? {})).toEqual(["Cars", "Name", "9z"]);
  expect(Object.keys(item.answers)).toContain("1a");
});

test("what has no titles stays as it is", () => {
  const item = { answers: null, questions: 1 };
  expect(withTitles(item, output)).toEqual(item);
  expect(withTitles({ row: { Name: "Asha" } }, {})).toEqual({
    row: { Name: "Asha" },
  });
});

test("a field is called what the settings saw of it", () => {
  const node = { input: {}, output };
  const settings = {
    seen: { questions: [{ id: "1a", title: "Name", isGone: true }] },
  };
  expect(titleOfField("form", node, settings)).toBe("Form title");
  expect(titleOfField("answers.1a", node, settings)).toBe("Name");
  expect(titleOfField("answers.9z", node, settings)).toBeUndefined();
  expect(titleOfField("other.1a", node, settings)).toBeUndefined();
});
