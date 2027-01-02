import type { WorkflowStep } from "@z8x/core/contracts";
import { describeNodes } from "@z8x/core/node-format";
import { nodes } from "@z8x/nodes";
import { expect, test } from "vitest";
import { filesToChoose, usedFiles } from "./used-files";

const descriptions = describeNodes(nodes);
const nodeOf = (step: { type: string; version: number }) =>
  descriptions.find(
    ({ type, version }) => type === step.type && version === step.version,
  );

const sheet = (
  name: string,
  spreadsheetId: string,
  spreadsheet: string,
  connectionId = "asha",
): WorkflowStep => ({
  id: name,
  name,
  type: name.startsWith("WATCH") ? "google-sheets-trigger" : "google-sheets",
  version: 1,
  connectionId,
  settings: {
    spreadsheetId,
    sheetId: "0",
    seen: { spreadsheet, tab: "All", columns: [], connectionId },
  },
});
const form: WorkflowStep = {
  ...sheet("FORM", "", ""),
  type: "google-form",
  version: 2,
  settings: {
    formId: "f",
    seen: { form: "Test drive", questions: null, connectionId: "asha" },
  },
};
const gone = { ...sheet("GONE", "x", "Gone"), type: "no-longer-there" };
const empty = { ...sheet("EMPTY", "", ""), settings: {} };

const steps = [
  sheet("WATCH", "leads", "Leads"),
  sheet("ADD", "stock", "Car stock"),
  sheet("FIND", "leads", "Leads"),
  sheet("BEN", "leads", "Leads", "ben"),
  form,
  gone,
  empty,
];
const accounts = [
  { id: "asha", name: "Google", accountName: "asha@example.com" },
  { id: "ben", name: "Ben", accountName: null },
];
const nothing = { id: "", name: "", connectionId: "" };

test("a file is there once for each account, with every step that uses it", () => {
  expect(usedFiles("spreadsheet", steps, nodeOf)).toEqual([
    {
      id: "leads",
      name: "Leads",
      connectionId: "asha",
      steps: ["WATCH", "FIND"],
    },
    { id: "stock", name: "Car stock", connectionId: "asha", steps: ["ADD"] },
    { id: "leads", name: "Leads", connectionId: "ben", steps: ["BEN"] },
  ]);
  expect(usedFiles("form", steps, nodeOf)).toEqual([
    { id: "f", name: "Test drive", connectionId: "asha", steps: ["FORM"] },
  ]);
});

test("a step can take only what its own account has chosen", () => {
  const files = usedFiles("spreadsheet", steps, nodeOf);
  const forBen = filesToChoose(files, nothing, "ben", accounts);
  expect(forBen.own.map(({ id }) => id)).toEqual(["leads"]);
  // The leads are not here again, because Ben has chosen them too.
  expect(forBen.others).toMatchObject([
    { id: "stock", account: "asha@example.com" },
  ]);
  // Nobody can switch to an account that is no longer connected.
  expect(
    filesToChoose(files, nothing, "ben", accounts.slice(1)).others,
  ).toEqual([]);
});

test("there is no list when it would hold nothing else than what is chosen", () => {
  const files = usedFiles("spreadsheet", [steps[0] ?? empty], nodeOf);
  const leads = { id: "leads", name: "Leads", connectionId: "asha" };
  const none = { own: [], others: [] };
  expect(filesToChoose([], nothing, "asha", accounts)).toEqual(none);
  expect(filesToChoose(files, leads, "asha", accounts)).toEqual(none);
  // Another account chose it, which the panel says itself.
  expect(filesToChoose(files, leads, "ben", accounts)).toEqual(none);
});

test("a file that was just chosen stands first until its step is saved", () => {
  const files = usedFiles("spreadsheet", steps, nodeOf);
  const bills = { id: "bills", name: "Bills", connectionId: "asha" };
  const { own } = filesToChoose(files, bills, "asha", accounts);
  expect(own.map(({ name, steps }) => [name, steps.length])).toEqual([
    ["Bills", 0],
    ["Leads", 2],
    ["Car stock", 1],
  ]);
});
