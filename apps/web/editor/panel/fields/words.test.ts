import { expect, test } from "vitest";
import { isUnfinished, withWords, wordsAsText, wordsIn } from "./words";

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

test("a reference without its end would take in the words after it", () => {
  for (const text of ["@<", "at @<FORM_1.na", "@<A.b>@ @<"]) {
    expect(isUnfinished(text), text).toBe(true);
  }
  for (const text of ["", "intern", "a@b", "@<A.b>@", "@<A.b>@, x"]) {
    expect(isUnfinished(text), text).toBe(false);
  }
});

test("no word is added twice", () => {
  expect(withWords(["Intern"], ["intern", "trainee", "Trainee"])).toEqual([
    "Intern",
    "trainee",
  ]);
});
