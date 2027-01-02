import type { JsonObject } from "@z8x/core/contracts";
import { defineNode } from "@z8x/core/node-format";
import { connection } from "../shared/google-sheets/connection";
import { readTable } from "../shared/google-sheets/read-table";
import { addRows } from "./add";
import { calculate } from "./calculate";
import { dashboardOf } from "./dashboards";
import { deleteRows } from "./delete";
import { findRows } from "./find";
import { formatSheet } from "./format";
import {
  ACTIONS,
  type ActionName,
  canBeThere,
  input,
  output,
} from "./settings";
import { updateRows } from "./update";

/** Only when it does not add every row. */
const WAYS_OF_ADDING = { added: "Added", there: "Already there" };

/** The ways out of each action, with what people read for them. */
const WAYS: Record<ActionName, Record<string, string>> = {
  add: {},
  find: { found: "Found", "not-found": "Not found" },
  update: { updated: "Updated", "not-found": "Not found" },
  delete: { deleted: "Deleted", "not-found": "Not found" },
  format: {},
  calculate: { calculated: "Calculated", "not-found": "Not found" },
};

const RUN = {
  add: addRows,
  find: findRows,
  update: updateRows,
  delete: deleteRows,
  format: formatSheet,
  calculate,
};

/** Of settings as they are saved, which may lack it. */
const actionIn = ({ action }: JsonObject): ActionName =>
  Object.hasOwn(ACTIONS, String(action)) ? (action as ActionName) : "add";

const waysOf = (settings: JsonObject) => {
  const action = actionIn(settings);
  return action === "add" && canBeThere(settings)
    ? WAYS_OF_ADDING
    : WAYS[action];
};

/** Everything that a workflow does with a tab of a spreadsheet, as one of six actions. */
export default defineNode({
  type: "google-sheets",
  version: 1,
  name: "Google Sheets",
  description:
    "Adds, finds, updates, deletes, formats or calculates with rows of a tab",
  icon: "google-sheets.svg",
  connection,
  readTable,
  input,
  output,
  items: "many",
  // The step does one thing for all its items. How a tab looks belongs to the
  // whole tab, so a value of one item has no place there.
  neverFilled: [
    "action",
    "headingRow",
    "ifThere",
    "newColumns",
    "columnFormats",
    "rowFormats",
  ],
  dashboard: (settings) => dashboardOf(actionIn(settings), settings),
  sideEffect: "write",
  // The others change nothing when they do the same twice. The second time, Delete
  // could take a row that came to match only after the first.
  ifUnsure: (settings) =>
    ["add", "delete"].includes(actionIn(settings)) ? "ask" : "resend",
  // Each tab is read once, and written in one or two requests, however many
  // items there are.
  atOnce: 100,
  branches: (settings) => Object.keys(waysOf(settings)),
  branchNames: waysOf,
  run: (args) => RUN[args.items[0]?.input.action ?? "add"](args),
});
