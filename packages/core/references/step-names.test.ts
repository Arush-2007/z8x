import { expect, test } from "vitest";
import { withStepIds, withStepNames } from "./reference";
import { cleanStepName, isStepName, nextStepName } from "./step-names";

test("a new step is named after its node's type, with the next number", () => {
  expect(nextStepName("http-request", [])).toBe("HTTP_REQUEST_1");
  expect(
    nextStepName("code", ["CODE_1", "HTTP_REQUEST_7", "CODE_x", "MY_CODE_9"]),
  ).toBe("CODE_2");
  expect(nextStepName("code", ["CODE_3"]), "a gap stays a gap").toBe("CODE_4");
  expect(nextStepName("code", ["CODE_10", "CODE_9"])).toBe("CODE_11");
  // Names that people typed do not break the numbers.
  expect(nextStepName("code", ["CODE_", "CODE_1.5", "CODE_1e3"])).toBe(
    "CODE_1",
  );
  expect(nextStepName("code", [`CODE_${"9".repeat(40)}`])).toBe("CODE_1");
});

test("a typed name becomes one that a reference can hold", () => {
  expect(cleanStepName("Summarize resume")).toBe("Summarize_resume");
  expect(cleanStepName("My Node!! (v2)")).toBe("My_Node_v2");
  expect(cleanStepName("a...b")).toBe("a_b");
  expect(cleanStepName("  hello  ")).toBe("hello");
  expect(cleanStepName("__weird__")).toBe("weird");
  expect(cleanStepName("!@#$%")).toBe("");
  // `@<inputs.city>@` reads one of the workflow's own inputs.
  expect(cleanStepName("inputs")).toBe("");

  const long = cleanStepName(`${"a".repeat(47)} tail`);
  expect(long).toBe("a".repeat(47));
  expect(isStepName(long)).toBe(true);
});

const names = new Map([
  ["id-1", "HTTP_REQUEST_1"],
  ["id-10", "HTTP_REQUEST_10"],
]);
const ids = new Map([...names].map(([id, name]) => [name, id]));
const toNames = (text: string) => withStepNames(text, (id) => names.get(id));
const toIds = (text: string) => withStepIds(text, (name) => ids.get(name));

test("names become ids and back", () => {
  const shown =
    "Hi @<HTTP_REQUEST_1.body.S. No.>@, @<HTTP_REQUEST_10>@ @<inputs.city>@";
  const saved = "Hi @<id-1.body.S. No.>@, @<id-10>@ @<inputs.city>@";
  expect(toIds(shown)).toBe(saved);
  expect(toNames(saved)).toBe(shown);
});

test("a name that no step has stays exactly as it was typed", () => {
  const typed = "@< HTTP_REQUEST_2 . body >@ @<>@ @<http_request_1.body>@ a@b";
  expect(toIds(typed)).toBe(typed);
  expect(withStepIds("@<inputs.city>@", () => "id-1")).toBe("@<inputs.city>@");
});
