import { describe, expect, test } from "vitest";
import { newRow } from "../form";
import type { PickerSource } from "../picker/picker-sources";
import {
  matchByName,
  matchColumns,
  withColumn,
  withFields,
} from "./match-columns";

const columns = ["Name", "Phone no.", "Status"];
const short = (rows: ReturnType<typeof newRow>[]) =>
  rows.map(({ name, value }) => `${name}=${value}`);

describe("matchColumns", () => {
  test("finds what goes into each column, and what has none", () => {
    const rows = [
      newRow("status ", "New"),
      newRow("Mobile", "@<a.phone>@"),
      newRow("Old", ""),
    ];
    const { columns: matched, missing } = matchColumns(columns, rows);
    expect(matched.map(({ row }) => row?.value)).toEqual([
      undefined,
      undefined,
      "New",
    ]);
    expect(short(missing)).toEqual(["Mobile=@<a.phone>@"]);
  });
});

test("a value is written under the column's own name, and never twice", () => {
  const rows = [newRow("status", "New")];
  expect(short(withColumn(columns, rows, "Status", "Paid"))).toEqual([
    "Status=Paid",
  ]);
  expect(short(withColumn(columns, rows, "Name", "Asha"))).toEqual([
    "status=New",
    "Name=Asha",
  ]);
  // Without a value it is a column like any other again.
  expect(withColumn(columns, rows, "Status", "")).toEqual([]);
});

test("automatic matching fills in only what is empty, and tells what is left", () => {
  const field = (label: string) => ({
    label,
    path: `FORM_1.${label}`,
    example: "",
    blocked: null,
  });
  const source = {
    fields: ["Phone No", "Status", "First name", "City", "city "].map(field),
  } as PickerSource;
  const rows = [newRow("Status", "New"), newRow("Phone no.", " ")];
  const { matches, unmatched } = matchByName(columns, rows, [], source);
  expect(matches.map(({ column }) => column)).toEqual(["Phone no."]);
  // “First name” is not “Name”, and two fields of one name get one column.
  expect(unmatched.map(({ label }) => label)).toEqual(["First name", "City"]);
  expect(short(withFields(columns, rows, matches))).toEqual([
    "Status=New",
    "Phone no.=@<FORM_1.Phone No>@",
  ]);
  const taken = matchByName(columns, rows, ["phone no."], source);
  expect(taken.matches).toEqual([]);
});
