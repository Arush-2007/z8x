import type { WorkflowDraft } from "@z8x/core/contracts";
import { autoLayoutNodes } from "./auto-layout";
import { ROW_PITCH } from "./canvas-metrics";

/**
 * Gives steps that nobody has placed a tidy place below the others. The server
 * does it, so that the browser need not download how.
 */
export function withPlaces(draft: WorkflowDraft): WorkflowDraft {
  const { steps, lines, layout = {} } = draft;
  const placed = new Map(
    steps.flatMap(({ id }) => {
      const place = Object.hasOwn(layout, id) ? layout[id] : undefined;
      return place ? [[id, place] as const] : [];
    }),
  );
  const missing = steps.filter(({ id }) => !placed.has(id));
  if (missing.length === 0) return draft;

  const others = [...placed.values()];
  const left = others.length > 0 ? Math.min(...others.map(({ x }) => x)) : 0;
  const top =
    others.length > 0
      ? Math.max(...others.map(({ y }) => y)) + ROW_PITCH * 2
      : 0;
  const tidy = autoLayoutNodes(
    missing.map(({ id }) => ({ id, position: { x: 0, y: 0 } })),
    lines.map(({ from, to }) => ({ source: from, target: to })),
  );
  for (const { id, position } of tidy) {
    placed.set(id, { x: position.x + left, y: position.y + top });
  }
  return { ...draft, layout: Object.fromEntries(placed) };
}
