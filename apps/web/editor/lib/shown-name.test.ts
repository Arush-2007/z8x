import { expect, it } from "vitest";
import { halfNameOf, shownName, widthOf } from "./shown-name";

it("shows the `_` of a name as a space", () => {
  expect(shownName("Add_private_job")).toBe("Add private job");
  expect(shownName("_hidden_")).toBe("hidden");
});

it("guesses the width of a text rather too wide than too narrow", () => {
  // Measured in the browser with the font of the canvas, at 13 pixels.
  expect(widthOf("Format private", 13)).toBeGreaterThan(92);
  expect(widthOf("MANUAL TRIGGER 1", 13)).toBeGreaterThan(125);
});

it("never counts more than the widest that a name can be", () => {
  expect(halfNameOf("x".repeat(48))).toBe(80);
});
