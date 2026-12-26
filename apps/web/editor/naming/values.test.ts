import { expect, test } from "vitest";
import type { PickerSource } from "../panel/picker/picker-sources";
import { findValues, shownValue } from "./values";

const field = (path: string, label: string, example = "") => ({
  path,
  label,
  example,
  blocked: null,
});
const sources = [
  {
    key: "s1",
    label: "Orders",
    sublabel: "Google Sheets Trigger",
    fields: [
      field("Orders.row.Order No.", "Order No.", "Z-1122"),
      field("Orders.row.Customer", "Customer"),
    ],
  },
  {
    key: "s2",
    label: "Bank",
    fields: [field("Bank.status", "Status code")],
  },
] as PickerSource[];

const found = (typed: string) =>
  findValues(sources, typed).map(({ key, fields }) => [
    key,
    ...fields.map(({ label }) => label),
  ]);

test("finds values by their name, their path, their step or its app", () => {
  const orders = ["s1", "Order No.", "Customer"];
  expect(found("")).toEqual([orders, ["s2", "Status code"]]);
  expect(found(" CUST ")).toEqual([["s1", "Customer"]]);
  expect(found("status")).toEqual([["s2", "Status code"]]);
  expect(found("row.order")).toEqual([["s1", "Order No."]]);
  expect(found("orders")).toEqual([orders]);
  expect(found("sheets")).toEqual([orders]);
  expect(found("nothing")).toEqual([]);
});

test("a chosen value keeps its place, also when no recent run gave it", () => {
  const names = new Map([["s1", "Orders"]]);
  const shown = (stepId: string, path: string) =>
    shownValue(sources, names, { stepId, path });
  expect(shown("s1", "row.Order No.")).toEqual({
    step: "Orders",
    field: "Order No.",
    example: "Z-1122",
  });
  expect(shown("s1", "row.Gone")).toEqual({
    step: "Orders",
    field: "row.Gone",
    example: "",
  });
  expect(shown("deleted", "x")).toBeNull();
});
