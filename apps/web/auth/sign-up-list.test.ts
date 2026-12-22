import { expect, test } from "vitest";
import { maySignUp } from "./sign-up-list";

test("only the listed addresses may sign up", () => {
  const list = "asha@example.com, Ravi@Example.com";
  expect(maySignUp("asha@example.com", list)).toBe(true);
  expect(maySignUp(" RAVI@example.com", list)).toBe(true);
  expect(maySignUp("eve@example.com", list)).toBe(false);
  // Part of an address, or two of them, is not a listed address.
  expect(maySignUp("a@example.com", list)).toBe(false);
  expect(maySignUp("example.com", list)).toBe(false);
});

test("a star means everyone, and nothing means nobody", () => {
  expect(maySignUp("eve@example.com", "*")).toBe(true);
  expect(maySignUp("eve@example.com", "*@example.com")).toBe(false);
  expect(maySignUp("eve@example.com", "")).toBe(false);
  expect(maySignUp("", "")).toBe(false);
  expect(maySignUp("eve@example.com")).toBe(false);
});
