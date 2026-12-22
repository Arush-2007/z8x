import type { Join } from "./auto-layout";

/** Whether a new line would close a loop: `target` already leads to `source`. */
export function wouldCreateCycle(
  source: string,
  target: string,
  joins: Join[],
): boolean {
  const after = new Map<string, string[]>();
  for (const join of joins) {
    const targets = after.get(join.source);
    if (targets) targets.push(join.target);
    else after.set(join.source, [join.target]);
  }
  const reached = new Set([target]);
  // A set also visits what is added to it on the way.
  for (const id of reached) {
    if (id === source) return true;
    for (const next of after.get(id) ?? []) reached.add(next);
  }
  return false;
}

/** Why a line cannot be drawn, in words for the person, or null when it can. */
export function invalidConnectionReason(
  { source, target }: Join,
  isTrigger: (stepId: string) => boolean,
  joins: Join[],
): string | null {
  if (!source || !target) return "That connection isn't valid";
  if (source === target) return "A node can't connect to itself";
  if (isTrigger(target)) return "Triggers can't receive a connection";
  if (wouldCreateCycle(source, target, joins)) {
    return "That connection would create a loop";
  }
  return null;
}
