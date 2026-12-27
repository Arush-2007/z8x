import { describe, expect, test } from "vitest";
import {
  applyPicked,
  hasReference,
  inShort,
  onOneLine,
  splitReferences,
  triggerRangeBefore,
  withLineBreaks,
} from "./variable-field";

describe("triggerRangeBefore", () => {
  test("finds the trigger the user just typed, with an empty query", () => {
    expect(triggerRangeBefore("Hi @<", 5)).toEqual({
      start: 3,
      end: 5,
      query: "",
    });
  });

  test("carries what has been typed since, and covers it", () => {
    // `end` is the caret, so the range spans `@<OG_S` — a pick has to replace
    // the half-typed name too, not just the two trigger characters.
    expect(triggerRangeBefore("Hi @<OG_S", 9)).toEqual({
      start: 3,
      end: 9,
      query: "OG_S",
    });
  });

  test("keeps the dotted field part in the query", () => {
    expect(triggerRangeBefore("@<og_sheets.j", 13)?.query).toBe("og_sheets.j");
  });

  test("stops at the punctuation that ends a reference", () => {
    // A finished token further back is not an invitation to keep typing into.
    expect(triggerRangeBefore("@<A.a>@ then", 12)).toBeNull();
    // A second `@` means the first reference is over.
    expect(triggerRangeBefore("@<A.a>@x", 8)).toBeNull();
  });

  test("does not reach across a newline", () => {
    expect(triggerRangeBefore("@<og\nsheets", 11)).toBeNull();
  });

  test("stops at a space, so an abandoned trigger stops claiming the line", () => {
    // Without this the query would be " team": the panel would go on filtering
    // while the user writes prose, Enter would stay captured (so a textarea
    // would stop accepting newlines), and a pick would overwrite from the stray
    // `@<` onwards — deleting the words typed after it.
    expect(triggerRangeBefore("Hi @< team", 10)).toBeNull();
    expect(triggerRangeBefore("Hi @<og sheets", 14)).toBeNull();
  });

  test("still fires on the trigger typed at the end of a word", () => {
    // The space rule must not cost the ordinary case of writing a sentence and
    // then starting a reference.
    expect(triggerRangeBefore("Hi @<og", 7)).toEqual({
      start: 3,
      end: 7,
      query: "og",
    });
  });

  test("attaches to the NEAREST opener when a finished token precedes it", () => {
    const value = "@<A.a>@ and @<og";
    expect(triggerRangeBefore(value, value.length)).toEqual({
      start: 12,
      end: 16,
      query: "og",
    });
  });

  test("ignores a lone @ and a missing caret", () => {
    expect(triggerRangeBefore("Hi @", 4)).toBeNull();
    expect(triggerRangeBefore("Hi @<", null)).toBeNull();
    expect(triggerRangeBefore("@", 1)).toBeNull();
  });

  test("fires at the very start of an empty field", () => {
    expect(triggerRangeBefore("@<", 2)).toEqual({
      start: 0,
      end: 2,
      query: "",
    });
  });
});

describe("splitReferences", () => {
  test("separates tokens from the prose around them", () => {
    expect(splitReferences("Hi @<AI_TEXT_1.output>@!")).toEqual([
      { text: "Hi ", isReference: false },
      { text: "@<AI_TEXT_1.output>@", isReference: true },
      { text: "!", isReference: false },
    ]);
  });

  test("handles back-to-back tokens and a token-only value", () => {
    expect(splitReferences("@<A.a>@@<B.b>@")).toEqual([
      { text: "@<A.a>@", isReference: true },
      { text: "@<B.b>@", isReference: true },
    ]);
  });

  test("returns plain text untouched and nothing for an empty value", () => {
    expect(splitReferences("no tokens here")).toEqual([
      { text: "no tokens here", isReference: false },
    ]);
    expect(splitReferences("")).toEqual([]);
  });

  test("always reproduces the input when concatenated", () => {
    for (const value of [
      "",
      "plain",
      "@<A.a>@",
      "a @<A.a>@ b @<B.b>@",
      "half open @< and @ alone",
    ]) {
      expect(
        splitReferences(value)
          .map((s) => s.text)
          .join(""),
      ).toBe(value);
    }
  });
});

describe("applyPicked", () => {
  const token = "@<AI_TEXT_1.output>@";

  test("consumes the trigger that opened the picker", () => {
    // "Hi @<" with the caret at the end.
    expect(
      applyPicked(
        "Hi @<",
        token,
        { start: 5, end: 5 },
        { start: 3, end: 5, query: "" },
      ),
    ).toEqual({ value: `Hi ${token}`, caret: 3 + token.length });
  });

  test("consumes the half-typed name along with the trigger", () => {
    // The whole point of the range covering the query: picking after typing
    // `@<og_s` must not leave `@<og_s` sitting in front of the token.
    expect(
      applyPicked(
        "Hi @<og_s",
        token,
        { start: 9, end: 9 },
        { start: 3, end: 9, query: "og_s" },
      ),
    ).toEqual({ value: `Hi ${token}`, caret: 3 + token.length });
  });

  test("falls back to the caret when the query has since been closed off", () => {
    // The recorded range still points at a `@<`, but the text under it now holds
    // a `>` — the reference was finished by other means, so overwriting that
    // span would eat a complete token.
    expect(
      applyPicked(
        "Hi @<A.a>@",
        token,
        { start: 10, end: 10 },
        { start: 3, end: 10, query: "og_s" },
      ),
    ).toEqual({ value: `Hi @<A.a>@${token}`, caret: 10 + token.length });
  });

  test("inserts at the caret when there is no trigger", () => {
    expect(applyPicked("Hi !", token, { start: 3, end: 3 }, null)).toEqual({
      value: `Hi ${token}!`,
      caret: 3 + token.length,
    });
  });

  test("replaces the selection when there is no trigger", () => {
    expect(applyPicked("Hi name!", token, { start: 3, end: 7 }, null)).toEqual({
      value: `Hi ${token}!`,
      caret: 3 + token.length,
    });
  });

  test("falls back to the caret when the recorded trigger is stale", () => {
    // The `@<` the trigger points at is gone — the range now covers "na".
    expect(
      applyPicked(
        "Hi name",
        token,
        { start: 7, end: 7 },
        { start: 3, end: 5, query: "" },
      ),
    ).toEqual({ value: `Hi name${token}`, caret: 7 + token.length });
  });

  test("falls back to the caret once prose has been typed after the trigger", () => {
    // Recorded while the reference was live, then the user typed a space and
    // carried on. Honouring the stale range would delete " team".
    expect(
      applyPicked(
        "Hi @< team",
        token,
        { start: 10, end: 10 },
        { start: 3, end: 10, query: "" },
      ),
    ).toEqual({ value: `Hi @< team${token}`, caret: 10 + token.length });
  });

  test("falls back to the caret when the range runs past the value", () => {
    // Recorded against a longer value that has since been cut back.
    expect(
      applyPicked(
        "Hi @<",
        token,
        { start: 5, end: 5 },
        { start: 3, end: 40, query: "og_sheets" },
      ),
    ).toEqual({ value: `Hi @<${token}`, caret: 5 + token.length });
  });

  test("appends when the caret is at the end of an empty value", () => {
    expect(applyPicked("", token, { start: 0, end: 0 }, null)).toEqual({
      value: token,
      caret: token.length,
    });
  });
});

describe("hasReference", () => {
  test("reports only complete tokens, repeatably", () => {
    expect(hasReference("@<A.a>@")).toBe(true);
    // Twice: a global regex driven with `test` would flip to false here.
    expect(hasReference("@<A.a>@")).toBe(true);
    expect(hasReference("@< unfinished")).toBe(false);
    expect(hasReference("")).toBe(false);
  });
});

test("a line break in a name survives an input, which cannot hold one", () => {
  const reference = "@<FORM_1.responses.Phone\n(with code)>@";
  const shown = onOneLine(reference);
  expect(shown).not.toContain("\n");
  expect(shown).toHaveLength(reference.length);
  expect(hasReference(shown)).toBe(true);
  expect(withLineBreaks(shown)).toBe(reference);
});

test("in short, a reference is only the name of its field", () => {
  const short = (value: string) =>
    inShort(splitReferences(value))
      .map(({ text, isReference }) => (isReference ? `[${text}]` : text))
      .join("");
  expect(short("Hi @<FORM_1.responses.Name>@, from @<CODE_1>@")).toBe(
    "Hi [Name], from [CODE_1]",
  );
  expect(short("@<FORM_1.responses.Phone no.>@")).toBe("[Phone no.]");
  expect(short("@<HOOK_1.body.items.0>@")).toBe("[items.0]");
});
