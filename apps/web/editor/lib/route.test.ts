import { describe, expect, it } from "vitest";
import { firstTurn, roomOf, routeOf } from "./route";
import { waysOf } from "./ways";

const from = { x: 0, y: 0 };
const two = waysOf([
  { id: "a", name: "Found" },
  { id: "b", name: "Not found" },
]);
const list = waysOf(
  ["a", "b", "c", "d"].map((id) => ({ id, name: `Way ${id}` })),
);
const exit = { name: "Write_total", isShared: false };

describe("routeOf", () => {
  it("draws a level line straight", () => {
    const { path } = routeOf({ from, to: { x: 200, y: 0 }, nameAtEnd: 40 });
    expect(path).toBe("M0 0L200 0");
  });

  it("turns before the name of a step that it comes up to", () => {
    const { turn } = routeOf({
      from: { x: 0, y: 200 },
      to: { x: 200, y: 0 },
      turnAfter: 500,
      nameAtEnd: 60,
    });
    // The middle of that step is at 227, and its name begins at 167.
    expect(turn.x).toBeLessThan(227 - 60);
    // One that comes from above has nothing in its way.
    const down = routeOf({
      from,
      to: { x: 200, y: 200 },
      turnAfter: 500,
      nameAtEnd: 60,
    });
    expect(down.turn.x).toBeGreaterThan(turn.x);
  });

  it("parts lines that share their beginning at the same sharp corner", () => {
    const to = [-200, 0, 200].map((y) => ({ x: 300, y }));
    const routes = to.map((end) =>
      routeOf({ from, to: end, turnAfter: 50, isShared: true, nameAtEnd: 0 }),
    );
    for (const { turn, path } of routes) {
      expect(turn).toEqual({ x: 50, y: 0 });
      expect(path).toMatch(/^M0 0L50 0/);
    }
    // Only the rest belongs to one line alone.
    expect(routes[0]?.pathAfterTurn).toMatch(/^M50 0/);
  });

  it("goes around below when the next step stands further left", () => {
    const { level } = routeOf({ from, to: { x: -300, y: 0 }, nameAtEnd: 40 });
    expect(level.y).toBeGreaterThan(79);
  });
});

describe("firstTurn", () => {
  it("turns beyond the name of its step", () => {
    const turn = (name: string) =>
      firstTurn({
        ...exit,
        name,
        ways: waysOf([]),
        index: 0,
        isDown: true,
      });
    // The line begins 37 to the right of the middle of the step.
    expect(turn("A_name_of_thirty_letters_or_so")).toBeGreaterThan(80 - 37);
    expect(turn("A")).toBeLessThan(turn("Another_long_name"));
  });

  it("passes the “+” of another way that it crosses", () => {
    const upper = { ...exit, ways: two, index: 0 };
    expect(firstTurn({ ...upper, isDown: true })).toBeGreaterThan(
      firstTurn({ ...upper, isDown: false }),
    );
  });

  it("turns the lines of a list one after the other, so that none cross", () => {
    const down = list.map((_, index) =>
      firstTurn({ ...exit, ways: list, index, isDown: true }),
    );
    // The lowest one turns first, and the ones above pass it.
    expect(down).toEqual(down.toSorted((a, b) => b - a));
    expect(new Set(down).size).toBe(4);
    expect(Math.min(...down)).toBeGreaterThanOrEqual(54);
  });
});

it("asks for more room behind a fork and a list than behind other steps", () => {
  const right = (ways: typeof list) => roomOf("Find", "Find Rows", ways).right;
  expect(right(two)).toBeGreaterThan(right(waysOf([])));
  expect(right(list)).toBeGreaterThan(right(two));
  // A long second line counts too.
  expect(roomOf("A", "Google Form Trigger", waysOf([])).left).toBeGreaterThan(
    roomOf("A", "Code", waysOf([])).left,
  );
});
