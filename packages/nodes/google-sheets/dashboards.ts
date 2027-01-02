import type { JsonObject } from "@z8x/core/contracts";
import type { Dashboard, LineWords } from "@z8x/core/node-format";
import {
  type ActionName,
  canBeThere,
  type Output,
  type Settings,
} from "./settings";

type Lines = LineWords<(keyof Output | keyof Settings) & string>[];

const about = "Sheet";
const rows = { kind: "rows", field: "row", one: "row", many: "rows" } as const;
/** The same words with the name of the tab, and without it while nobody knows it. */
const inTab = (words: Lines[number], place: string): Lines => [
  { ...words, text: `${words.text} ${place} {setting.seen.tab}` },
  words,
];
const notFound = inTab(
  {
    label: "Not found",
    text: "No matching row",
    when: { branch: "not-found" },
    isQuiet: true,
  },
  "in",
);
const rowsNotFound = {
  count: "done",
  one: "row not found",
  many: "rows not found",
  short: "not found",
  when: { branch: "not-found" },
} as const;

const timesNotFound = {
  ...rowsNotFound,
  one: "time not found",
  many: "times not found",
} as const;

/** What people see of a step with each action. */
const DASHBOARDS: Record<ActionName, Dashboard<Settings, Output>> = {
  add: {
    about,
    output: { rowNumber: "value" },
    lines: [
      {
        label: "Added",
        text: "Row {rowNumber} added to {setting.seen.tab}",
        when: { items: 1 },
      },
      ...inTab({ label: "Added", text: "{items|row|rows} added" }, "to"),
    ],
    content: { ...rows, title: "{items|row|rows} added", marked: "all" },
    numbers: [
      { count: "items", one: "row added", many: "rows added", isMain: true },
    ],
  },
  find: {
    about,
    lines: [
      ...notFound,
      ...inTab({ label: "Found", text: "{items|row|rows} found" }, "in"),
    ],
    content: {
      ...rows,
      title: "{items|row|rows} found",
      when: { branch: "found" },
    },
    numbers: [
      {
        count: "done",
        one: "time found",
        many: "times found",
        when: { branch: "found" },
      },
      timesNotFound,
      {
        count: "items",
        one: "row found",
        many: "rows found",
        when: { branch: "found" },
      },
    ],
  },
  update: {
    about,
    output: { rowNumber: "value" },
    lines: [
      ...notFound,
      {
        label: "Updated",
        text: "Row {rowNumber} updated in {setting.seen.tab}",
        when: { items: 1 },
      },
      ...inTab({ label: "Updated", text: "{items|row|rows} updated" }, "in"),
    ],
    content: {
      ...rows,
      title: "{items|row|rows} updated",
      marked: { setting: "values" },
      when: { branch: "updated" },
    },
    numbers: [
      {
        count: "items",
        one: "row updated",
        many: "rows updated",
        short: "updated",
        isMain: true,
        when: { branch: "updated" },
      },
      rowsNotFound,
    ],
  },
  delete: {
    about,
    lines: [
      ...notFound,
      ...inTab({ label: "Deleted", text: "{items|row|rows} deleted" }, "from"),
    ],
    content: {
      ...rows,
      title: "{items|row|rows} deleted",
      when: { branch: "deleted" },
    },
    numbers: [
      {
        count: "items",
        one: "row deleted",
        many: "rows deleted",
        short: "deleted",
        isMain: true,
        when: { branch: "deleted" },
      },
      rowsNotFound,
    ],
  },
  format: {
    about,
    output: { result: "value" },
    lines: [
      ...inTab(
        {
          label: "Checked",
          text: "Format already right",
          when: { kept: "result", is: "already formatted" },
          isQuiet: true,
        },
        "in",
      ),
      ...inTab({ label: "Formatted", text: "Format set" }, "in"),
    ],
  },
  calculate: {
    about,
    lines: [
      ...notFound,
      ...inTab(
        { label: "Calculated", text: "{items|result|results} calculated" },
        "from",
      ),
    ],
    content: {
      ...rows,
      one: "result",
      many: "results",
      title: "{items|result|results} calculated",
      when: { branch: "calculated" },
    },
    numbers: [
      {
        count: "done",
        one: "time calculated",
        many: "times calculated",
        when: { branch: "calculated" },
      },
      timesNotFound,
    ],
  },
};

const isAdded = { branch: "added" } as const;
/** For a step that first looks whether the row is there already. */
const ADDS_WHEN_NEW: Dashboard<Settings, Output> = {
  ...DASHBOARDS.add,
  output: { rowNumber: "value", result: "value" },
  lines: [
    {
      label: "Updated",
      text: "Row {rowNumber} updated in {setting.seen.tab}",
      when: { kept: "result", is: "updated" },
    },
    ...inTab(
      {
        label: "Updated",
        text: "Row updated",
        when: { kept: "result", is: "updated" },
      },
      "in",
    ),
    ...inTab(
      {
        label: "Already there",
        text: "Row already there",
        when: { branch: "there" },
        isQuiet: true,
      },
      "in",
    ),
    ...(DASHBOARDS.add.lines ?? []),
  ],
  content: {
    ...rows,
    title: "{items|row|rows} added",
    marked: "all",
    when: isAdded,
  },
  numbers: [
    {
      count: "items",
      one: "row added",
      many: "rows added",
      isMain: true,
      when: isAdded,
    },
    {
      count: "items",
      one: "row already there",
      many: "rows already there",
      short: "already there",
      when: { branch: "there" },
    },
  ],
};

export const dashboardOf = (action: ActionName, settings: JsonObject) =>
  action === "add" && canBeThere(settings) ? ADDS_WHEN_NEW : DASHBOARDS[action];
