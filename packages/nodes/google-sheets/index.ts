import type { JsonObject } from "@z8x/core/contracts";
import { defineNode } from "@z8x/core/node-format";
import { connection } from "../shared/google-sheets/connection";
import { addRows } from "./add";
import { DASHBOARDS } from "./dashboards";
import { deleteRows } from "./delete";
import { findRows } from "./find";
import { formatSheet } from "./format";
import { ACTIONS, type ActionName, input, output } from "./settings";
import { updateRows } from "./update";

/** The ways out of each action, with what people read for them. */
const WAYS: Record<ActionName, Record<string, string>> = {
  add: {},
  find: { found: "Found", "not-found": "Not found" },
  update: { updated: "Updated", "not-found": "Not found" },
  delete: { deleted: "Deleted", "not-found": "Not found" },
  format: {},
};

const RUN = {
  add: addRows,
  find: findRows,
  update: updateRows,
  delete: deleteRows,
  format: formatSheet,
};

/** Of settings as they are saved, which may lack it. */
const actionIn = ({ action }: JsonObject): ActionName =>
  Object.hasOwn(ACTIONS, String(action)) ? (action as ActionName) : "add";

/** Everything that a workflow does with a tab of a spreadsheet, as one of five actions. */
export default defineNode({
  type: "google-sheets",
  version: 1,
  name: "Google Sheets",
  description: "Adds, finds, updates, deletes or formats rows of a tab",
  icon: "google-sheets.svg",
  connection,
  input,
  output,
  items: "many",
  // The step does one thing for all its items. How a tab looks belongs to the
  // whole tab, so a value of one item has no place there.
  neverFilled: ["action", "styles", "columnTypes", "customRules"],
  dashboard: (settings) => DASHBOARDS[actionIn(settings)],
  sideEffect: "write",
  // The others change nothing when they do the same twice. The second time, Delete
  // could take a row that came to match only after the first.
  ifUnsure: (settings) =>
    ["add", "delete"].includes(actionIn(settings)) ? "ask" : "resend",
  // Each tab is read once, and written in one or two requests, however many
  // items there are.
  atOnce: 100,
  branches: (settings) => Object.keys(WAYS[actionIn(settings)]),
  branchNames: (settings) => WAYS[actionIn(settings)],
  run: (args) => RUN[args.items[0]?.input.action ?? "add"](args),
});
