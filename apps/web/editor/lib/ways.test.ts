import { describe, expect, it } from "vitest";
import { shapeOf, wayOffset, waysOf } from "./ways";

const branch = (id: string) => ({ id, name: id.toUpperCase() });

describe("waysOf", () => {
  it("gives a step without branches one way that has no name", () => {
    expect(waysOf([], [null])).toEqual([{ id: null, name: "", colour: null }]);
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
  expect(wayOffset(1, 0)).toBe(0);
  expect(wayOffset(2, 0)).toBe(-wayOffset(2, 1));
  expect(wayOffset(5, 4) - wayOffset(5, 3)).toBe(36);
});
