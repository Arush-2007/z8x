import type { ActionLine } from "../contracts/history-store";
import type { Json, JsonObject } from "../contracts/json";
import type { RunOutput } from "../engine/plan";
import {
  asSetIn,
  type KeptAs,
  type NodeInStep,
} from "../node-format/define-node";
import { PermanentError } from "../node-format/errors";
import { INPUTS, referencesIn } from "../references/reference";
import { asText, resolveSettings } from "../references/resolve";
import type { Draft, Drafts } from "./lines";
import { nameOf } from "./name";
import { asOneText, Reader, type Source } from "./reader";

const LONGEST_REASON = 300;

/**
 * Adds the values that each node keeps, and the name of the run. All of them are
 * read in one trip, however many lines there are. A value that nobody can tell is
 * left out.
 */
export async function withKeptValues(
  { lines, outputs }: Drafts,
  source: Source,
): Promise<{ lines: ActionLine[]; name: string | null }> {
  const steps = new Map(source.workflow.steps.map((step) => [step.id, step]));
  const reader = new Reader(source);
  const plans = lines.map((line) => {
    const step = steps.get(line.stepId);
    const node = step && source.nodes.find(step.type, step.version);
    if (!step || !node?.dashboard) return null;
    const isSame = line.version === source.run.version;
    // Before the run was moved, the step may have had other settings.
    const settings = isSame ? step.settings : {};
    return planOf(line, settings, asSetIn(node, step.settings), reader);
  });
  const referred = new Set(plans.flatMap((plan) => plan?.referred ?? []));
  const name = nameOf(source, outputs, reader);
  await reader.read();
  const filled = new Map([
    ...outputs,
    ...[...referred].flatMap((stepId): [string, RunOutput][] => {
      const output = outputs.get(stepId);
      return output
        ? [[stepId, { ...output, items: reader.itemsOf(stepId) }]]
        : [];
    }),
  ]);
  const references = {
    outputs: filled,
    inputs: Object.fromEntries(
      source.workflow.inputs.map(({ name, value }) => [name, value]),
    ),
  };
  const written = lines.map((draft, index) => {
    const { row: _row, given: _given, origin: _origin, ...line } = draft;
    const plan = plans[index];
    if (!plan) return { ...line, kept: null };
    const kept: JsonObject = {};
    for (const { name, as, valuesOf } of plan.values) {
      const value = keptValue(valuesOf(references), as);
      if (value !== undefined) kept[name] = value;
    }
    return {
      ...line,
      error: line.error ?? plan.reason(),
      kept: Object.keys(kept).length > 0 ? kept : null,
    };
  });
  return { lines: written, name: name() };
}

type References = Parameters<typeof resolveSettings>[3];

interface Plan {
  values: {
    name: string;
    as: KeptAs;
    /** One for each item. Empty if they are not known. */
    valuesOf(references: References): unknown[];
  }[];
  /** Why its items took the way for what went wrong, if they did. */
  reason(): string | null;
  /** The earlier steps whose values fill in its settings. */
  referred: string[];
}

/** Says where each value of a line comes from, and asks for it. */
function planOf(
  line: Draft,
  written: JsonObject,
  node: NodeInStep,
  reader: Reader,
): Plan {
  const { output = {}, settings = {}, failedWay } = node.dashboard ?? {};
  const { row, given } = line;
  const hasOutput = line.status === "succeeded" && !row?.isAnswerLost;
  const itemsWith = (fields: string[]) => {
    const items = row
      ? reader.want(row, "output", fields)
      : reader.wantStart(line.stepId, fields);
    return () => given.map((index) => items()[index]);
  };
  const referred: string[] = [];

  /** The setting as the node got it. */
  const settingOf = (name: string): Plan["values"][number]["valuesOf"] => {
    if (!row) return () => [];
    // Those of a step that succeeded belong to an item that did not.
    if (row.hasFilledSettings && !hasOutput) {
      const saved = reader.want(row, "settings", [name]);
      return () => saved().map((item) => asOneText(item[name]));
    }
    const { origin } = line;
    const setting = written[name];
    if (setting === undefined || !origin) return () => [];
    for (const { stepId, path } of referencesIn(setting)) {
      if (stepId === INPUTS) continue;
      referred.push(stepId);
      reader.wantStep(stepId, path);
    }
    return (references) => {
      try {
        const filled = resolveSettings(
          node,
          { [name]: setting },
          origin,
          references,
        );
        return [asOneText(filled[name])];
      } catch (error) {
        // Nothing leads to such a value, or a person said only that it arrived.
        if (error instanceof PermanentError) return [];
        throw error;
      }
    };
  };

  const values = [
    ...Object.entries(output).map(([name, as = "value"]) => {
      if (!hasOutput) return { name, as, valuesOf: settingOf(name) };
      const items = itemsWith([name]);
      return { name, as, valuesOf: () => items().map((item) => item?.[name]) };
    }),
    ...Object.entries(settings).map(([name, as = "value"]) => ({
      name,
      as,
      valuesOf: settingOf(name),
    })),
  ];
  if (!hasOutput || !failedWay || line.way !== failedWay.branch) {
    return { values, reason: () => null, referred };
  }
  const items = itemsWith(failedWay.reason);
  const reason = () => {
    const [first] = items();
    const parts = failedWay.reason.flatMap((name) => first?.[name] || []);
    return parts.map(asText).join(": ").slice(0, LONGEST_REASON) || "Failed";
  };
  return { values, reason, referred };
}

function keptValue(values: unknown[], as: KeptAs): Json | undefined {
  const [first] = values;
  switch (as) {
    case "value":
      return first === null || first === "" ? undefined : (first as Json);
    case "address":
      return typeof first === "string" ? withoutSecrets(first) : undefined;
    case "length":
      return values.length > 0 && values.every(Array.isArray)
        ? values.flat().length
        : undefined;
    case "range":
      return values.length > 0 && values.every((one) => typeof one === "number")
        ? {
            least: values.reduce((a, b) => Math.min(a, b)),
            most: values.reduce((a, b) => Math.max(a, b)),
            sum: values.reduce((a, b) => a + b),
          }
        : undefined;
  }
}

function withoutSecrets(address: string): string {
  const url = URL.parse(address);
  if (url) return `${url.origin}${url.pathname}`;
  return address.replace(/[?#].*$/s, "").replace(/\/\/[^/]*@/, "//");
}
