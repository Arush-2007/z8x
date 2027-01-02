"use client";

import { useNodesInitialized, useStoreApi } from "@xyflow/react";
import type { WorkflowBox, WorkflowDraft } from "@z8x/core/contracts";
import { useLayoutEffect, useMemo, useState } from "react";
import { later } from "../components/later";
import { StepsBox } from "./box";
import type { Deletion } from "./box-deletion";
import { type CanvasActions, FIT_VIEW, OPENING_VIEW } from "./canvas-actions";
import {
  type BoxView,
  type EditorContextValue,
  useEditor,
} from "./editor-context";
import {
  foldedBoxOf,
  frameOf,
  grouped,
  movedLines,
  openRect,
  rectOfStep,
  seenOf,
  stepsIn,
} from "./lib/boxes";
import type { StepNode } from "./lib/draft";
import { useValue, Value } from "./lib/value";
import { useSelectedBoxes } from "./use-selected-boxes";

const DeletionDialog = later(() =>
  import("./box-deletion").then((loaded) => loaded.DeletionDialog),
);

/** The box whose name is being written. A new one is named at once. */
const namedBox = new Value<string | null>(null);

/** Below this zoom, names would be smaller than a person can read. */
const SMALLEST_OPEN = 10 / 13;
const none: WorkflowBox[] = [];

/** Puts the selected steps in a box of their own, and asks for its name. */
export function groupSteps(
  { session, boxView }: EditorContextValue,
  { shown }: CanvasActions,
): void {
  const steps = shown().nodes.flatMap(({ id, selected }) =>
    selected ? [id] : [],
  );
  if (steps.length === 0) return;
  const id = crypto.randomUUID();
  const boxes = boxView.get()?.boxes ?? session.draft.boxes;
  session.changeBoxes(grouped(boxes, steps, id));
  namedBox.set(id);
}

/**
 * The boxes of a workflow. They are kept in the session and not in React Flow,
 * which knows only steps. The steps of a folded box stay where they are, and are
 * not seen.
 */
export function Boxes({
  isWaiting,
  onReady,
}: {
  /** The workflow was opened just now, and nothing of it is seen yet. */
  isWaiting: boolean;
  onReady: () => void;
}) {
  const { session, boxView } = useEditor();
  const store = useStoreApi<StepNode>();
  const saved =
    useValue(session.history, ({ present }) => present.boxes) ?? none;
  /** All are shown folded, although nobody has folded one. It is not saved. */
  const [isOverview, setIsOverview] = useState(false);
  const boxes = useMemo(
    () => (isOverview && isUntouched(saved) ? saved.map(folded) : saved),
    [saved, isOverview],
  );
  const named = useValue(namedBox);
  const [deletion, setDeletion] = useState<Deletion | null>(null);

  const change = (next: WorkflowDraft["boxes"]) => session.changeBoxes(next);
  const edit = (id: string, edited: Partial<WorkflowBox>) =>
    change(boxes.map((box) => (box.id === id ? { ...box, ...edited } : box)));

  /** As it is framed when it is opened, or when a person asks for all of it. */
  const frame = (shown: WorkflowBox[], { maxZoom }: { maxZoom: number }) => {
    const { nodes, edges, width, height } = store.getState();
    const open = shown.flatMap((box) => {
      const steps = box.isFolded ? [] : stepsIn(box, nodes);
      return steps.length > 0 ? [openRect(steps)] : [];
    });
    const seen = seenOf({ nodes, edges }, shown).nodes.map(rectOfStep);
    return frameOf([...seen, ...open], { width, height }, maxZoom);
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: the rest follows from the boxes
  useLayoutEffect(() => {
    const view: Omit<BoxView, "lines"> = {
      boxes,
      seen: (canvas) => seenOf(canvas, boxes),
      fit: () =>
        void store
          .getState()
          .panZoom?.setViewport(frame(boxes, FIT_VIEW), { duration: 300 }),
      open: (step) => {
        const box = foldedBoxOf(boxes, step);
        if (box) edit(box.id, { isFolded: false });
      },
      mayDelete: ({ nodes, edges }) => {
        if (!nodes.some(({ id }) => foldedBoxOf(boxes, id))) return true;
        setDeletion({ nodes, edges, boxes });
        return false;
      },
    };
    let last: unknown[] = [];
    const look = () => {
      const { nodes, edges } = store.getState();
      if (last[0] === nodes && last[1] === edges) return;
      last = [nodes, edges];
      const before = boxView.get();
      const lines = sameOnes(
        movedLines({ nodes, edges }, boxes),
        before?.lines,
      );
      if (before?.boxes === boxes && before.lines === lines) return;
      boxView.set({ ...view, lines });
    };
    look();
    return store.subscribe(look);
  }, [boxes, boxView, store]);
  useLayoutEffect(() => () => boxView.set(null), [boxView]);

  const isMeasured = useNodesInitialized();
  // biome-ignore lint/correctness/useExhaustiveDependencies: it happens once
  useLayoutEffect(() => {
    if (!isWaiting || !isMeasured) return;
    const isLarge =
      isUntouched(saved) && frame(saved, OPENING_VIEW).zoom < SMALLEST_OPEN;
    setIsOverview(isLarge);
    void store
      .getState()
      .panZoom?.setViewport(
        frame(isLarge ? saved.map(folded) : saved, OPENING_VIEW),
      );
    onReady();
  }, [isWaiting, isMeasured]);

  useSelectedBoxes(boxes);

  return (
    <>
      <Hidden boxes={boxes} />
      {boxes.map((box) => (
        <StepsBox
          key={box.id}
          box={box}
          isNamed={named === box.id}
          onName={(isNamed) => namedBox.set(isNamed ? box.id : null)}
          onEdit={(edited) => edit(box.id, edited)}
          onUngroup={() => change(boxes.filter(({ id }) => id !== box.id))}
          onDelete={() => {
            const { nodes, edges } = store.getState();
            const isIn = (id: string) => box.steps.includes(id);
            setDeletion({
              nodes: stepsIn(box, nodes),
              edges: edges.filter(
                ({ source, target }) => isIn(source) || isIn(target),
              ),
              boxes,
            });
          }}
        />
      ))}
      {deletion && (
        <DeletionDialog {...deletion} onClose={() => setDeletion(null)} />
      )}
    </>
  );
}

const isUntouched = (boxes: WorkflowBox[]) =>
  boxes.every(({ isFolded }) => isFolded === undefined);
const folded = (box: WorkflowBox) => ({ ...box, isFolded: true });

/** Keeps the lines that are as they were, so that only the others are drawn. */
function sameOnes(now: BoxView["lines"], before: BoxView["lines"] = {}) {
  let isSame = Object.keys(now).length === Object.keys(before).length;
  for (const [id, ends] of Object.entries(now)) {
    const known = before[id];
    if (known !== undefined && JSON.stringify(known) === JSON.stringify(ends)) {
      now[id] = known;
    } else isSame = false;
  }
  return isSame ? before : now;
}

/**
 * Hides what is in folded boxes. React Flow's own `hidden` would forget how large
 * the steps are, and it would count as a change to the canvas.
 */
function Hidden({ boxes }: { boxes: WorkflowBox[] }) {
  const { boxView } = useEditor();
  const lines = useValue(boxView, (view) => view?.lines);
  const inside = boxes.flatMap(({ isFolded, steps }) =>
    isFolded
      ? steps.map((id) => `.react-flow__node[data-id=${quoted(id)}]`)
      : [],
  );
  const between = Object.entries(lines ?? {}).flatMap(([id, ends]) =>
    ends === null ? [`.react-flow__edge[data-id=${quoted(id)}]`] : [],
  );
  const all = [...inside, ...between];
  if (all.length === 0) return null;
  return <style>{`${all.join()}{visibility:hidden!important}`}</style>;
}
const quoted = (id: string) => `"${CSS.escape(id)}"`;
