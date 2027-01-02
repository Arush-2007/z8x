import {
  type OpenedLine,
  readOpenedLines,
  readVersions,
  type WorkflowScope,
} from "@z8x/adapters/postgres";
import { findColumn } from "@z8x/core/columns";
import {
  ANSWER_LOST,
  type Json,
  type JsonObject,
  type WorkflowStep,
} from "@z8x/core/contracts";
import type { LineContent, SeenTab } from "@z8x/core/node-format";
import { namesGivenIn, withTitles } from "@z8x/core/references";
import { database } from "../../database";
import { describe } from "../../runs/describe-step";
import { nodeIn } from "../step-table";

const MOST_BYTES = 1024 * 1024;
const ROWS_SHOWN = 100;
/** As many runs as stand together on the page. */
const MOST_LINES = 50;

export interface SheetRow {
  number: string;
  cells: { value: string; isMarked: boolean }[];
}

/** What a click on a line shows. */
export type OpenedContent =
  /** Its run was deleted. It ended in this month, such as `2026-12`. */
  | { kind: "gone"; month: string | null }
  /** `lost`: nobody knows what the app answered. */
  | { kind: "too-large" | "lost" }
  | {
      kind: "rows";
      spreadsheet: string;
      tab: string;
      columns: string[];
      rows: SheetRow[];
      count: number;
      /** Only of rows in which some cells are marked, and others not. */
      markedColumns: string[];
    }
  /** One record for each item, such as each answer to a form. */
  | {
      kind: "fields";
      records: { name: string; value: string }[][];
      count: number;
    }
  | { kind: "text"; texts: string[] };

/** Null if the workspace has no such line, or if its node has nothing to open. */
export async function readContent(
  scope: WorkflowScope,
  stepId: string,
  asked: { runId: string; place: number }[],
): Promise<OpenedContent | null> {
  const places = asked.slice(0, MOST_LINES);
  const lines = await readOpenedLines(database(), scope, stepId, {
    lines: places,
    mostBytes: Math.floor(MOST_BYTES / Math.max(1, places.length)),
  });
  const [newest] = lines.toSorted((a, b) => b.version - a.version);
  if (!newest) return null;
  const versions = await readVersions(database(), scope, [newest.version]);
  const step = versions
    .get(newest.version)
    ?.steps.find(({ id }) => id === stepId);
  const content = step && nodeIn(step)?.dashboard?.content;
  if (!content) return null;
  return contentOf(lines, content, step);
}

export function contentOf(
  lines: OpenedLine[],
  content: LineContent,
  step: Pick<WorkflowStep, "type" | "version" | "settings">,
): OpenedContent {
  if (lines.every(({ isGone }) => isGone)) {
    return { kind: "gone", month: lines[0]?.month ?? null };
  }
  if (lines.every(isTooLarge)) return { kind: "too-large" };
  const items = lines.flatMap(itemsOf);
  if (items.length > 0 && items.every((item) => ANSWER_LOST in item)) {
    return { kind: "lost" };
  }
  switch (content.kind) {
    case "rows":
      return rowsOf(items, content, step);
    case "fields":
      return {
        kind: "fields",
        records: items.slice(0, ROWS_SHOWN).map((item) => {
          const read = withTitles(item, describe(step)?.output ?? {});
          return Object.entries(asObject(read[content.field])).map(
            ([name, value]) => ({ name, value: asText(value) }),
          );
        }),
        count: items.length,
      };
    case "text":
      return {
        kind: "text",
        texts: items.map((item) => asText(item[content.field] ?? null)),
      };
  }
}

const isTooLarge = ({ isTooLarge, output }: OpenedLine) =>
  isTooLarge || output?.kind === "file";

/** The items that took the branch of this line. */
function itemsOf({ output, branches, way }: OpenedLine): JsonObject[] {
  if (!output || output.kind === "file") return [];
  return branches
    ? output.items.filter((_, index) => (branches[index] ?? null) === way)
    : output.items;
}

function rowsOf(
  items: JsonObject[],
  { field, marked }: Extract<LineContent, { kind: "rows" }>,
  step: Parameters<typeof contentOf>[2],
): OpenedContent {
  const { settings } = step;
  const seen = asObject(settings.seen) as Partial<SeenTab>;
  const rows = items.map((item) => ({ item, row: asObject(item[field]) }));
  const named = new Set(rows.flatMap(({ row }) => Object.keys(row)));
  const { input, output } = describe(step) ?? {};
  const inOrder = namesGivenIn(
    output?.properties?.[field] ?? {},
    input ?? {},
    settings,
  ).map(({ name }) => name);
  // Postgres does not keep the order of the columns. The settings tell it.
  const columns = [
    ...inOrder.filter((column) => named.delete(column)),
    ...named,
  ];
  const changed = new Set<string>();
  const markedIn = (item: JsonObject): string[] => {
    if (marked === undefined) return [];
    if (marked === "all") return columns;
    const names =
      "field" in marked
        ? asList(item[marked.field])
        : Object.keys(asObject(settings[marked.setting]));
    const found = names.flatMap((name) => {
      const column = columns[findColumn(columns, name)];
      return column === undefined ? [] : [column];
    });
    if (found.length === 0) return columns;
    for (const column of found) changed.add(column);
    return found;
  };
  return {
    kind: "rows",
    spreadsheet: seen.spreadsheet ?? "",
    tab: seen.tab ?? "",
    columns,
    rows: rows.slice(0, ROWS_SHOWN).map(({ item, row }) => {
      const names = new Set(markedIn(item));
      return {
        number: asText(item.rowNumber ?? null),
        cells: columns.map((column) => ({
          value: asText(row[column] ?? null),
          isMarked: names.has(column),
        })),
      };
    }),
    count: rows.length,
    markedColumns: columns.filter((column) => changed.has(column)),
  };
}

const asObject = (value: Json | undefined): JsonObject =>
  value && typeof value === "object" && !Array.isArray(value) ? value : {};
const asList = (value: Json | undefined): string[] =>
  Array.isArray(value) ? value.map(String) : [];

/** A question of a form can have several answers. */
function asText(value: Json): string {
  if (value === null) return "";
  if (Array.isArray(value)) return value.map(asText).join(", ");
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}
