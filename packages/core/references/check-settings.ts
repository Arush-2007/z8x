import type { JsonObject } from "../contracts/json";
import type { AnyNode } from "../node-format/define-node";
import { referencesIn } from "./reference";

export interface SettingProblem {
  /** Where it is, such as `url` or `cases.0.value`. Null for the settings as a whole. */
  setting: string | null;
  /** The node's own words. */
  message: string;
}

type Issue = NonNullable<
  ReturnType<AnyNode["input"]["safeParse"]>["error"]
>["issues"][number];

/**
 * Compares a step's settings, as a person wrote them, with what its node asks
 * for. A value that holds a reference is only known during a run, so a complaint
 * about it is left out. An empty value is always reported.
 */
export function checkSettings(
  node: Pick<AnyNode, "input">,
  settings: JsonObject,
): SettingProblem[] {
  const { error } = node.input.safeParse(settings);
  return (error?.issues ?? [])
    .filter((issue) => !dependsOnReference(issue, settings))
    .map((issue) => ({
      setting: issue.path.length > 0 ? issue.path.join(".") : null,
      message: messageOf(issue),
    }));
}

/** Complaints that stay true whatever the texts inside a list or group become. */
const ABOUT_SHAPE = new Set<Issue["code"]>([
  "invalid_type",
  "too_small",
  "too_big",
  "unrecognized_keys",
]);

function dependsOnReference(issue: Issue, settings: JsonObject): boolean {
  // About a name in a record. Names are never filled in.
  if (issue.code === "invalid_key") return false;
  let value: unknown = settings;
  for (const key of issue.path) {
    value = (value as Record<PropertyKey, unknown> | undefined)?.[key];
  }
  if (typeof value !== "string" && ABOUT_SHAPE.has(issue.code)) return false;
  return referencesIn(value).length > 0;
}

/** Zod puts the node's words about a wrong name one level deeper. */
function messageOf(issue: Issue): string {
  const [inner] = issue.code === "invalid_key" ? issue.issues : [];
  return inner?.message ?? issue.message;
}
