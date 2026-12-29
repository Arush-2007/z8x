import type { Dashboard, LineWords } from "@z8x/core/node-format";
import type { ActionName, Output, Settings } from "./settings";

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

/** What people see of a step with each action. */
export const DASHBOARDS: Record<ActionName, Dashboard<Settings, Output>> = {
  add: {
    about,
    output: { rowNumber: "value" },
    lines: [
      {
        label: "Added",
        text: "Row {rowNumber} added to {setting.seen.tab}",
      },
      ...inTab({ label: "Added", text: "Row added" }, "to"),
    ],
    content: { ...rows, title: "{items|row|rows} added", marked: "all" },
    numbers: [
      { count: "done", one: "row added", many: "rows added", isMain: true },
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
      {
        count: "done",
        one: "time not found",
        many: "times not found",
        short: "not found",
        when: { branch: "not-found" },
      },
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
};
