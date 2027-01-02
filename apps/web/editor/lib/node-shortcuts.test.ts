import { describe, expect, it } from "vitest";
import { shouldSuppressShortcut } from "./node-shortcuts";

describe("shouldSuppressShortcut", () => {
  it("leaves the keys to a field, an editable text or a dialog", () => {
    for (const tag of ["INPUT", "textarea", "SELECT"]) {
      expect(shouldSuppressShortcut(tag, false, false)).toBe(true);
    }
    expect(shouldSuppressShortcut("DIV", true, false)).toBe(true);
    expect(shouldSuppressShortcut("BUTTON", false, true)).toBe(true);
  });

  it("takes them on the canvas", () => {
    expect(shouldSuppressShortcut("DIV", false, false)).toBe(false);
    expect(shouldSuppressShortcut(undefined, false, false)).toBe(false);
  });
});
