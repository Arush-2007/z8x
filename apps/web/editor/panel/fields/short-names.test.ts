import { expect, test } from "vitest";
import { isShortName, renameIn, shortNameFor } from "./short-names";

test.each([
  ["HTTP_REQUEST_1.body.price", "price"],
  ["FORM_1.responses.Phone no.", "Phone_no"],
  ["FORM_1.responses.कीमत", "कीमत"],
  ["HTTP_REQUEST_1.body.items.0", "items"],
  ["HTTP_REQUEST_1.body.2nd price", "nd_price"],
  ["HTTP_REQUEST_1.body.round", "round_value"],
  ["HTTP_REQUEST_1", "HTTP_REQUEST_1"],
  ["1.2", "value"],
])("%s is called %s", (path, name) => {
  expect(shortNameFor(path, [])).toBe(name);
  expect(isShortName(name)).toBe(true);
});

test("a name that is taken gets a number", () => {
  expect(shortNameFor("A.price", ["price"])).toBe("price_2");
  expect(shortNameFor("A.price", ["price", "price_2"])).toBe("price_3");
});

test("renaming changes the whole name, and only that", () => {
  expect(
    renameIn("formula", "price * price_2 + unit_price + price", "price", "p"),
  ).toBe("p * price_2 + unit_price + p");
  expect(
    renameIn(
      "code",
      "return input.price + input.prices + my.input.price + price;",
      "price",
      "cost",
    ),
  ).toBe("return input.cost + input.prices + my.input.price + price;");
  expect(renameIn("formula", "कीमत * 2", "कीमत", "मूल्य")).toBe("मूल्य * 2");
});

test("names that a formula or code could not read are refused", () => {
  expect(["unit price", "2nd", "a-b", "", "Round"].filter(isShortName)).toEqual(
    [],
  );
});
