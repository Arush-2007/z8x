import { expect, it } from "vitest";
import { freeCorner } from "./free-corner";

const canvas = { width: 1000, height: 600 };
const map = { width: 174, height: 92, margin: 22 };
const at = (left: number, top: number) => ({
  left,
  top,
  right: left + 80,
  bottom: top + 120,
});
const corner = (...boxes: ReturnType<typeof at>[]) =>
  freeCorner(boxes, canvas, map);

it("puts the small map into the first corner without a step", () => {
  expect(corner()).toBe("bottom-right");
  expect(corner(at(900, 500))).toBe("bottom-left");
  expect(corner(at(900, 500), at(60, 450))).toBe("top-right");
});

it("hides the small map when every corner has a step", () => {
  expect(corner(at(900, 500), at(60, 450), at(850, 20))).toBeNull();
});
