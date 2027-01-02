import { expect, it } from "vitest";
import { mapOf } from "./map-view";

const map = { width: 135, height: 74 };
const view = (...places: [number, number][]) =>
  mapOf(
    {
      nodes: places.map(([x, y], at) => ({ id: `${at}`, position: { x, y } })),
      edges: [{ source: "0", target: "1" }],
      transform: [0, 0, 1],
      width: 1300,
      height: 700,
    },
    map,
  );
const inMap = (
  { left, top, scale }: ReturnType<typeof view>,
  x: number,
  y: number,
) => ({
  x: (x - left) * scale,
  y: (y - top) * scale,
});

it("fits all steps and what is seen into the map", () => {
  const far = view([0, 0], [6000, 2000]);
  for (const [x, y] of [
    [0, 0],
    [1300, 700],
    [6080, 2080],
  ] as const) {
    const place = inMap(far, x, y);
    expect(place.x).toBeGreaterThanOrEqual(0);
    expect(place.x).toBeLessThanOrEqual(map.width);
    expect(place.y).toBeGreaterThanOrEqual(0);
    expect(place.y).toBeLessThanOrEqual(map.height);
  }
  expect(far.scale).toBeLessThan(view([0, 0], [600, 200]).scale);
});

it("draws each step large enough to be seen, and a line for each connection", () => {
  const { steps, lines } = view([0, 0], [60_000, 0]);
  expect(steps.match(/M/g)).toHaveLength(2);
  expect(steps).toContain("h5v4");
  expect(lines.match(/M/g)).toHaveLength(1);
});

it("draws an empty workflow", () => {
  const { steps, lines } = view();
  expect([steps, lines]).toEqual(["", ""]);
});
