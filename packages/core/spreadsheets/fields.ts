import { ANSWER_LOST } from "../contracts/items";
import type { Json, JsonObject } from "../contracts/json";
import type { DescribedSchema } from "../node-format/field";
import { asText } from "../references/resolve";
import type { Cell } from "./workbook";

/** A wider tab is of no use to anybody, and data can have any number of names. */
const MOST_FIELDS = 500;
const MOST_COLUMNS = 1_000;
/** A record with more names than this is a value, not columns. */
const MOST_IN_RECORD = 100;
const OTHERS = "Other fields";

/** What the values of a field have been so far. */
interface Seen {
  /** `nothing` is only null, and in a `record` are these names. */
  kind: "nothing" | "record" | "value";
  names: Set<string>;
}
const NOTHING: Seen = { kind: "nothing", names: new Set() };

interface Column {
  title: string;
  read(item: JsonObject): Cell;
}

/**
 * Finds the columns for the items of a step. It must see them all first: each
 * field gets one, and a record such as the row of a sheet one for each name in it.
 */
export class FieldColumns {
  private readonly fields = new Map<string, Seen>();
  private hasOthers = false;

  see(item: JsonObject): void {
    for (const [name, value] of Object.entries(item)) {
      if (name === ANSWER_LOST) continue;
      let field = this.fields.get(name);
      if (field === undefined) {
        if (this.fields.size === MOST_FIELDS) {
          this.hasOthers = true;
          continue;
        }
        field = { kind: "nothing", names: new Set() };
        this.fields.set(name, field);
      }
      if (field.kind === "value" || value === null) continue;
      field.kind = isRecord(value) ? "record" : "value";
      if (!isRecord(value)) continue;
      for (const key of Object.keys(value)) field.names.add(key);
      if (field.names.size > MOST_IN_RECORD) field.kind = "value";
    }
  }

  /**
   * In the order of the node's output, and of the columns that the panel saw,
   * because Postgres does not keep the order of names. No title is one of the
   * `others` that stand in the tab.
   */
  columns(
    output: DescribedSchema,
    seenColumns: string[],
    others: string[],
  ): Column[] {
    const known = output.properties ?? {};
    const names = inOrderOf(Object.keys(known), this.fields.keys());
    const columns: Column[] = [];
    const taken = new Set(others);
    const add = (title: string, read: Column["read"], inside?: string) => {
      const full = inside && taken.has(title) ? `${inside}: ${title}` : title;
      let own = full;
      for (let count = 2; taken.has(own); count++) own = `${full} ${count}`;
      taken.add(own);
      columns.push({ title: own, read });
    };
    for (const name of names) {
      const title = known[name]?.title ?? name;
      const { kind, names: inside } = this.fields.get(name) ?? NOTHING;
      if (kind === "record" && columns.length + inside.size <= MOST_COLUMNS) {
        for (const key of inOrderOf(seenColumns, inside)) {
          const read = (item: JsonObject) => {
            const record = item[name];
            return isRecord(record) ? cellOf(record[key]) : null;
          };
          add(key, read, title);
        }
      } else {
        add(title, (item) => cellOf(item[name]));
      }
    }
    if (this.hasOthers) {
      add(OTHERS, (item) => {
        const others = Object.entries(item).filter(
          ([name]) => !this.fields.has(name) && name !== ANSWER_LOST,
        );
        return others.length > 0
          ? JSON.stringify(Object.fromEntries(others))
          : null;
      });
    }
    return columns;
  }
}

const isRecord = (value: Json | undefined): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The ones that are in both, in the order of the first, and then the others. */
function inOrderOf(first: string[], all: Iterable<string>): string[] {
  const left = new Set(all);
  return [...first.filter((name) => left.delete(name)), ...left];
}

function cellOf(value: Json | undefined): Cell {
  if (value === undefined || value === null) return null;
  if (typeof value !== "object") return value;
  // Such as the recipients of an email.
  return Array.isArray(value) && value.every((one) => typeof one !== "object")
    ? value.map(asText).join(", ")
    : asText(value);
}
