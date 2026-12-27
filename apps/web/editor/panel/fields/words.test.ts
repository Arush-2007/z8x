import { expect, test } from "vitest";
import { withWords, wordsAsText, wordsIn } from "./words";

test("a text with commas holds several words", () => {
  expect(wordsIn("intern, data science ,,internship, ")).toEqual([
    "intern",
    "data science",
    "internship",
  ]);
  expect(wordsIn(" , ")).toEqual([]);
  expect(wordsAsText(["a", "", "b c"])).toBe("a, b c");
});

test("a comma inside a reference ends no word", () => {
  const reference = "@<FORM_1.responses.Name, first>@";
  expect(wordsIn(`a, ${reference} b, c`)).toEqual(["a", `${reference} b`, "c"]);
  expect(wordsIn("a, @<FORM_1.responses.Name, fi")).toEqual([
    "a",
    "@<FORM_1.responses.Name, fi",
  ]);
});

test("no word is added twice", () => {
  expect(withWords(["Intern"], ["intern", "trainee", "Trainee"])).toEqual([
    "Intern",
    "trainee",
  ]);
});
