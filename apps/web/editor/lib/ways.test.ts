import { describe, expect, it } from "vitest";
import { listHeight, shapeOf, wayOffset, waysOf } from "./ways";

const branch = (id: string) => ({ id, name: id.toUpperCase() });

describe("waysOf", () => {
  it("gives a step without branches one way that has no name", () => {
    expect(waysOf([], [null])).toEqual([
      { id: null, name: "", colour: null, down: 0 },
    ]);
  });

  it("shows no name when there is only one way", () => {
    expect(waysOf([branch("a")])[0]?.name).toBe("");
  });

  it("colours the first two ways, but not in a long list", () => {
    const colours = (count: number) =>
      waysOf(["a", "b", "c", "d"].slice(0, count).map(branch)).map(
        ({ colour }) => colour,
      );
    expect(colours(2)).toEqual([1, 2]);
    expect(colours(3)).toEqual([1, 2, null]);
    expect(colours(4)).toEqual([null, null, null, null]);
  });

  it("keeps a way that is gone while a line still leaves by it", () => {
    const ways = waysOf([branch("a")], ["a", "old", "old", null]);
    expect(ways.map(({ id, name }) => [id, name])).toEqual([
      ["a", "A"],
      ["old", "Deleted"],
    ]);
  });
});

it("draws a step by how many ways out it has", () => {
  const shape = (count: number) =>
    shapeOf(waysOf(["a", "b", "c"].slice(0, count).map(branch)));
  expect([0, 1, 2, 3].map(shape)).toEqual(["tab", "tab", "fork", "list"]);
});

it("places the ways of a list below each other, and those of a fork around the middle", () => {
  const ways = (ids: string) => waysOf([...ids].map(branch));
  expect(wayOffset(ways("a"), 0)).toBe(0);
  expect(wayOffset(ways("ab"), 0)).toBe(-wayOffset(ways("ab"), 1));
  expect(wayOffset(ways("abcde"), 4) - wayOffset(ways("abcde"), 3)).toBe(36);
});

describe("a stretched list", () => {
  const downs = (ids: string, rows: Record<string, number>) =>
    waysOf([...ids].map(branch), [], { rows }).map(({ down }) => down);

  it("has its rows where they were saved", () => {
    expect(downs("abc", { a: 113, b: 223, c: 333 })).toEqual([113, 223, 333]);
  });

  it("puts a new row right below the one above, and moves the next ones", () => {
    expect(downs("anbc", { a: 113, b: 130, c: 400 })).toEqual([
      113, 149, 185, 400,
    ]);
  });

  it("ends below its last row, as far as that one is from the one above", () => {
    const height = (rows?: Record<string, number>) =>
      listHeight(waysOf([..."abc"].map(branch), [], { rows }));
    expect(height()).toBe(58 + 3 * 36);
    expect(height({ a: 113, b: 223, c: 333 })).toBe(333 + 55);
    expect(height({ a: 113, b: 223, c: 900 })).toBe(900 + 55);
  });
});

it("lets every way of a folded list leave at the same place", () => {
  const ways = waysOf([..."abc"].map(branch), [], { isFolded: true });
  expect(shapeOf(ways)).toBe("tab");
  expect(ways.map((_, index) => wayOffset(ways, index))).toEqual([0, 0, 0]);
  // Two ways are a fork, which is small already.
  expect(shapeOf(waysOf([..."ab"].map(branch), [], { isFolded: true }))).toBe(
    "fork",
  );
});
