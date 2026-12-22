import type { JsonObject } from "@z8x/core/contracts";
import type { AnyNode } from "@z8x/core/node-format";
import { checkSettings, type SettingProblem } from "@z8x/core/references";
import { nextTime } from "@z8x/core/triggers";

/**
 * Everything wrong with a step's settings that can be known without its
 * workflow. Only for the server, because it needs the node itself.
 */
export function problemsWith(
  node: AnyNode,
  settings: JsonObject,
): SettingProblem[] {
  const problems = checkSettings(node, settings);
  if (problems.length > 0 || node.start?.kind !== "schedule") return problems;
  // The schema sees only the shape of a schedule. Whether it can be read, and
  // ever comes, is otherwise found while publishing.
  try {
    const schedule = node.start.schedule(node.input.parse(settings));
    nextTime(schedule, "UTC", new Date());
    return [];
  } catch {
    return [
      {
        setting: null,
        message:
          "That schedule isn’t valid. Check the cron expression and timezone.",
      },
    ];
  }
}
