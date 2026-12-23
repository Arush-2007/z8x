import type { ResourceChange } from "../contracts/items";
import type { Json } from "../contracts/json";
import type { OwnChange } from "../contracts/trigger-store";

/**
 * Decides whether changes that a check found should start a workflow.
 *
 * Returns the depth of the new run, or null to start nothing because this
 * workflow made every change itself. A change that any workflow made leads one
 * round deeper, so workflows that keep starting each other reach the limit.
 *
 * @param recent what workflows wrote since the last look, by place
 */
export function depthOfStart(
  workflowId: string,
  changes: ResourceChange[],
  recent: ReadonlyMap<string, OwnChange[]>,
): number | null {
  const madeBy = changes.map(({ place, value }) =>
    (recent.get(place) ?? []).filter((made) => sameJson(made.value, value)),
  );
  const allItsOwn =
    changes.length > 0 &&
    madeBy.every((makers) =>
      makers.some((maker) => maker.workflowId === workflowId),
    );
  if (allItsOwn) return null;

  const depths = madeBy.flat().map(({ depth }) => depth);
  return depths.length === 0 ? 0 : Math.max(...depths) + 1;
}

/** Whether some workflow is known to have made each of these changes. */
export function isExplained(
  changes: ResourceChange[],
  recent: ReadonlyMap<string, OwnChange[]>,
): boolean {
  return changes.every(({ place, value }) =>
    recent.get(place)?.some((made) => sameJson(made.value, value)),
  );
}

/** Postgres keeps an object's keys in its own order, so order does not count. */
export function sameJson(a: Json, b: Json): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  if (typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((value, index) => sameJson(value, b[index] ?? null))
    );
  }
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every(
      (key) =>
        Object.hasOwn(b, key) && sameJson(a[key] ?? null, b[key] ?? null),
    )
  );
}
