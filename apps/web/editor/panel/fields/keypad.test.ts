import { describe, expect, test } from "vitest";
import { applyBackspace, nextBracket } from "./keypad";

describe("applyBackspace", () => {
  const at = (caret: number) => ({ start: caret, end: caret });

  test("deletes the character before the caret", () => {
    expect(applyBackspace("123", at(3), [])).toEqual({ value: "12", caret: 2 });
    expect(applyBackspace("1234", at(2), [])).toEqual({
      value: "134",
      caret: 1,
    });
  });

  test("deletes a selection", () => {
    expect(applyBackspace("123456", { start: 1, end: 4 }, [])).toEqual({
      value: "156",
      caret: 1,
    });
  });

  test("does nothing at the start", () => {
    expect(applyBackspace("123", at(0), [])).toEqual({
      value: "123",
      caret: 0,
    });
    expect(applyBackspace("", at(0), [])).toEqual({ value: "", caret: 0 });
  });

  test("deletes the name of a value in one press", () => {
    const names = ["price", "price_2"];
    expect(applyBackspace("1 + price", at(9), names)).toEqual({
      value: "1 + ",
      caret: 4,
    });
    expect(applyBackspace("price_2 * 3", at(7), names)).toEqual({
      value: " * 3",
      caret: 0,
    });
  });

  test("deletes other words, and half a name, letter by letter", () => {
    expect(applyBackspace("round", at(5), ["price"]).value).toBe("roun");
    expect(applyBackspace("price", at(4), ["price"]).value).toBe("prie");
  });
});

describe("nextBracket", () => {
  test("opens when nothing is open", () => {
    expect(nextBracket("", 0)).toBe("(");
    expect(nextBracket("2 + 3", 5)).toBe("(");
    expect(nextBracket("(2 + 3)", 7)).toBe("(");
  });

  test("closes an open bracket", () => {
    expect(nextBracket("(2 + 3", 6)).toBe(")");
    expect(nextBracket("((1", 3)).toBe(")");
  });

  test("counts only brackets before the caret", () => {
    expect(nextBracket("(2 + 3", 0)).toBe("(");
  });
});
