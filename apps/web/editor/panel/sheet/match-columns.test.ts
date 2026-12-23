import { describe, expect, test } from "vitest";
import { newRow } from "../form";
import type { PickerSource } from "../picker/picker-sources";
import { matchByName, matchColumns, withColumn } from "./match-columns";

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
});

test("matching by name fills in only what is empty", () => {
  const field = (label: string) => ({
    label,
    path: `FORM_1.${label}`,
    example: "",
    blocked: null,
  });
  const sources = [
    { fields: [field("Phone No"), field("Status"), field("City")] },
  ] as PickerSource[];
  const rows = [newRow("Status", "New"), newRow("Phone no.", " ")];
  expect(short(matchByName(columns, rows, sources))).toEqual([
    "Status=New",
    "Phone no.=@<FORM_1.Phone No>@",
  ]);
});
