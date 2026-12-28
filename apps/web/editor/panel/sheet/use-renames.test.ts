import { describeNodes } from "@z8x/core/node-format";
import { nodes } from "@z8x/nodes";
import { expect, test } from "vitest";
import { openForm } from "../form";
import { withLaterAnswers } from "./use-renames";

test("somebody who goes back gets the names that were said since", () => {
  const read = describeNodes(nodes).find(
    ({ type }) => type === "google-sheets-update",
  );
  if (!read) throw new Error("There is no such node");
  const formWith = (column: string) =>
    openForm(
      read.input,
      { conditions: [{ column, operator: "equals", compareTo: "x" }] },
      () => undefined,
    );
  const columnIn = (form: ReturnType<typeof formWith>) =>
    JSON.stringify(form.values.conditions).match(/"column":"([^"]*)"/)?.[1];
  const said = (isRenamed: boolean | null) => [
    { was: "Phone", is: "Mobile", isRenamed },
  ];
  const later = (column: string, ...of: ReturnType<typeof said>[]) =>
    columnIn(
      withLaterAnswers(read.input, formWith(column), of[0] ?? [], of[1] ?? []),
    );
  expect(later("Mobile", said(true), said(true))).toBe("Mobile");
  // The column has yet another name now, and nobody was asked about that one yet.
  expect(later("Mobile", said(true), [])).toBe("Phone");
  expect(later("Phone", [], said(null))).toBe("Phone");
  expect(later("Phone", said(null), said(true))).toBe("Mobile");
});
