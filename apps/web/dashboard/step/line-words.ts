import type { StepLine } from "@z8x/adapters/postgres";
import type { Json, JsonObject } from "@z8x/core/contracts";
import type { LineWords, NodeInStep } from "@z8x/core/node-format";
import { formatDuration } from "../../runs/format-duration";
import { inFull } from "../numbers";

/** What a line says on the page of its step. */
export interface Said {
  /** On the small label. */
  label: string;
  /** Begins with the name of the run, if there is one. */
  text: string;
  below: string | null;
  /** Red, amber and grey. Green is `good`. */
  look: "good" | "quiet" | "wentOn" | "failed";
}

type Line = Pick<
  StepLine,
  | "status"
  | "way"
  | "items"
  | "arrived"
  | "kept"
  | "error"
  | "startedAt"
  | "finishedAt"
  | "worked"
>;

/** Where the values of the words come from. */
export interface LineSource {
  line: Line;
  node: NodeInStep;
  /** The settings of the version that the step had then. */
  settings: JsonObject;
  branchName: (id: string) => string;
  timeZone: string;
}

/**
 * Puts the words of the node together. `runName` is null where the page counts
 * something else, such as emails, and shows the run beside it.
 */
export function wordsOf(source: LineSource, runName: string | null): Said {
  const { line, node } = source;
  const hasFailed = line.status === "failed";
  const wentWrong = hasFailed || line.error !== null;
  const { lines = [], failedWay } = node.dashboard ?? {};
  let said: { label: string; text: string; below: string | null } | undefined;
  let isQuiet = false;
  for (const words of lines) {
    if (!holds(words, line)) continue;
    const text = filled(words.text, source);
    const label = filled(words.label, source);
    if (text === null || label === null) continue;
    const below = words.below ? filled(words.below, source) : null;
    said = { label, text, below };
    isQuiet = words.isQuiet === true;
    break;
  }
  if (!said && !hasFailed && line.way !== null) {
    const text = `went to ${source.branchName(line.way)}`;
    said = { label: "Routed", text, below: null };
  }
  const { label, text, below } = said ?? {
    ...{ label: "Done", text: hasFailed ? "failed" : "done", below: null },
  };
  const went = failedWay && line.way === failedWay.branch;
  return {
    label: hasFailed ? "Failed" : label,
    text: runName === null ? firstLarge(text) : joined(runName, text),
    below: went ? "Failed · Workflow continued" : (line.error ?? below),
    look: hasFailed
      ? "failed"
      : wentWrong
        ? "wentOn"
        : isQuiet
          ? "quiet"
          : "good",
  };
}

/** “Z-1122 went to True”, but “Z-1122 · Row 14 updated in Orders”. */
const joined = (runName: string, text: string) =>
  /^\p{Ll}/u.test(text) ? `${runName} ${text}` : `${runName} · ${text}`;

/** An address is written as it is, also when a line begins with it. */
const firstLarge = (text: string) =>
  text.includes("@") ? text : text.charAt(0).toUpperCase() + text.slice(1);

function holds({ when }: LineWords, line: Line): boolean {
  const hasFailed = line.status === "failed";
  if (when && "status" in when) return hasFailed;
  // An email that failed still says to whom, but a row was not added.
  if (hasFailed) return false;
  if (!when) return true;
  if ("items" in when) return line.items === when.items;
  if ("branch" in when) return line.way === when.branch;
  return String(line.kept?.[when.kept]) === when.is;
}

const PLACE = /\{([^{}|]+)((?:\|[^{}|]*)*)\}/g;

/** Null if one of its values is not known. */
export function filled(text: string, source: LineSource): string | null {
  const own = source.line.kept;
  let isKnown = true;
  const result = text.replace(PLACE, (_, name: string, shapes: string) => {
    const value = valueIn(name, source);
    const [, first, second] = shapes.split("|");
    // The number of a row or a status is a name, and has no commas.
    const isCount = second !== undefined || !Object.hasOwn(own ?? {}, name);
    const words =
      first === "clock"
        ? clock(value, source)
        : isCount && typeof value === "number"
          ? inFull(value)
          : asWords(value);
    if (words === null || words === "") {
      isKnown = false;
      return "";
    }
    if (second === undefined) return words;
    return `${words} ${Number(value) === 1 ? first : second}`;
  });
  return isKnown ? result : null;
}

/** The names that `text` of a line may have in it, for the test of every node. */
export const placesIn = (text: string): string[] =>
  [...text.matchAll(PLACE)].map(([, name = ""]) => name);

function valueIn(name: string, source: LineSource): Json | undefined {
  const { line, settings, branchName, timeZone } = source;
  switch (name) {
    case "items":
      return line.items;
    case "arrived":
      return line.arrived ?? undefined;
    case "left-out":
      return line.arrived === null ? undefined : line.arrived - line.items;
    case "branch":
      return line.way === null ? undefined : branchName(line.way);
    case "worked":
      return line.worked;
    case "took":
      return line.startedAt
        ? inWords(line.finishedAt.getTime() - line.startedAt.getTime())
        : undefined;
    case "ended":
      return line.finishedAt.toLocaleString("en-GB", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        timeZone,
      });
  }
  if (!name.startsWith("setting.")) return partOf(line.kept, name);
  const setting = partOf(settings, name.slice("setting.".length));
  // Nobody can tell what a reference in it was then.
  return typeof setting === "string" && setting.includes("@<")
    ? undefined
    : setting;
}

const partOf = (value: Json | undefined, path: string): Json | undefined =>
  path
    .split(".")
    .reduce<Json | undefined>(
      (inside, name) =>
        inside && typeof inside === "object" && !Array.isArray(inside)
          ? inside[name]
          : undefined,
      value,
    );

function asWords(value: Json | undefined): string | null {
  if (value === undefined || value === null) return null;
  if (Array.isArray(value)) return value.map(asWords).join(", ");
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

function clock(value: Json | undefined, { timeZone }: LineSource) {
  const time = new Date(String(value));
  return Number.isNaN(time.getTime())
    ? null
    : time.toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone,
      });
}

const UNITS = [
  ["day", 24 * 60 * 60_000],
  ["hour", 60 * 60_000],
  ["minute", 60_000],
] as const;

/** Such as “1 hour 30 minutes”. The column beside it has the exact time. */
function inWords(ms: number): string {
  const first = UNITS.findIndex(([, size]) => ms >= size);
  if (first === -1) return formatDuration(ms);
  let left = ms;
  return UNITS.slice(first, first + 2)
    .flatMap(([name, size]) => {
      const count = Math.floor(left / size);
      left -= count * size;
      return count === 0 ? [] : `${count} ${name}${count === 1 ? "" : "s"}`;
    })
    .join(" ");
}
