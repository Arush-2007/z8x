"use client";

import { useReactFlow, useStore, ViewportPortal } from "@xyflow/react";
import type { WorkflowBox } from "@z8x/core/contracts";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  EllipsisIcon,
  FolderIcon,
  PlusIcon,
} from "lucide-react";
import { type KeyboardEvent, type PointerEvent, useRef, useState } from "react";
import { later } from "../components/later";
import { useMenu } from "../components/use-menu";
import { useCanvasActions } from "./canvas-actions";
import { useEditor } from "./editor-context";
import { boxStatus, countOf, type Rect, rectOf, stepsIn } from "./lib/boxes";
import type { StepNode } from "./lib/draft";
import { useValue } from "./lib/value";
import { ProblemBadge, SelectedBadge, StatusBadge } from "./status-badge";
import { useTextScale } from "./use-text-scale";

const BoxMenu = later(() =>
  import("./box-menu").then((loaded) => loaded.BoxMenu),
);

/** As the contract has it. */
const LONGEST_NAME = 60;
/** Further than a hand trembles in a click. */
const DRAG_AFTER = 4;
/** With more, the name of a folded box would have no room. */
const MOST = 1.3;
const resize = (style: CSSStyleDeclaration, scale: number) =>
  style.setProperty("--text-scale", `${scale}`);

const isSameRect = (a: Rect, b: Rect) =>
  a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

/** A box around its steps, or folded to about the size of two. */
export function StepsBox({
  box,
  isNamed,
  onName,
  onEdit,
  onUngroup,
  onDelete,
}: {
  box: WorkflowBox;
  /** Its name is being written. */
  isNamed: boolean;
  onName: (isNamed: boolean) => void;
  onEdit: (edited: Partial<WorkflowBox>) => void;
  onUngroup: () => void;
  onDelete: () => void;
}) {
  const { tool, stepStates, session } = useEditor();
  const isMoving = useValue(tool) === "move";
  const isFolded = Boolean(box.isFolded);
  const { x, y, width, height } = useStore(
    ({ nodes, edges }) => rectOf(box, stepsIn(box, nodes), edges),
    isSameRect,
  );
  const isSelected = useStore(({ nodeLookup }) =>
    box.steps.every((id) => nodeLookup.get(id)?.selected),
  );
  const { problemsOf } = useValue(session.check);
  const status = boxStatus(
    box.steps,
    useValue(stepStates),
    (step) => problemsOf[step] !== undefined,
  );
  const drag = useBoxDrag(box, isSelected);
  const { buttonProps, menuProps } = useMenu(BoxMenu);
  const text = useTextScale(MOST, resize);
  const count = countOf(box.steps.length);
  const toggle = () => onEdit({ isFolded: !isFolded });
  const ToggleIcon = isFolded ? ChevronRightIcon : ChevronDownIcon;

  return (
    <ViewportPortal>
      <section
        aria-label={`${box.name}, ${count}`}
        className="steps-box"
        data-colour={box.colour}
        data-folded={isFolded || undefined}
        data-state={isFolded ? status.state : undefined}
        data-selected={isSelected || undefined}
        style={{ transform: `translate(${x}px, ${y}px)`, width, height }}
      >
        <div
          ref={text}
          className={`steps-box-head ${isMoving ? "" : "nopan"}`}
          {...(!isMoving && drag)}
        >
          <FolderIcon className="steps-box-icon" />
          <div className="steps-box-texts">
            {isNamed ? (
              <NameField
                name={box.name}
                onDone={(name) => {
                  onName(false);
                  if (name && name !== box.name) onEdit({ name });
                }}
              />
            ) : (
              <h2
                className="steps-box-name"
                title={box.name}
                onDoubleClick={() => onName(true)}
              >
                {box.name}
              </h2>
            )}
            <p className="steps-box-count">
              {isFolded && status.text && <strong>{status.text}</strong>}
              <span>{count}</span>
            </p>
          </div>
          <span className="steps-box-menu">
            <button
              type="button"
              className="bar-button"
              aria-label={`More for ${box.name}`}
              title="Rename, colour, ungroup or delete"
              {...buttonProps}
            >
              <EllipsisIcon />
            </button>
            {menuProps && (
              <BoxMenu
                {...menuProps}
                box={box}
                onRename={() => onName(true)}
                onColour={(colour) => onEdit({ colour })}
                onToggle={toggle}
                onUngroup={onUngroup}
                onDelete={onDelete}
              />
            )}
          </span>
          <button
            type="button"
            className="bar-button steps-box-fold"
            aria-expanded={!isFolded}
            aria-label={`${isFolded ? "Open" : "Fold"} ${box.name}`}
            title={isFolded ? "Open" : "Fold"}
            onClick={toggle}
          >
            <ToggleIcon />
          </button>
        </div>
        {isFolded && (
          <>
            {status.state === "problem" ? (
              <ProblemBadge label={status.text} />
            ) : (
              <StatusBadge status={status.state} />
            )}
            <SelectedBadge />
            <OpenEnd box={box} />
          </>
        )}
      </section>
    </ViewportPortal>
  );
}

/** Dragging the head of a box moves its steps, and a click selects them. */
function useBoxDrag({ steps }: WorkflowBox, isSelected: boolean) {
  const { selectOnly, nudge, settle } = useCanvasActions();
  const { getZoom } = useReactFlow();
  const held = useRef<{ x: number; y: number; isMoving: boolean }>(null);
  const select = (isAdded: boolean) =>
    selectOnly(
      ({ id, selected }) =>
        steps.includes(id) || (isAdded && Boolean(selected)),
    );
  return {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      const { target, button, clientX: x, clientY: y } = event;
      if (button !== 0 || (target as Element).closest("button, input")) return;
      // React also tells about its menu, which is drawn elsewhere.
      if (!event.currentTarget.contains(target as Element)) return;
      held.current = { x, y, isMoving: false };
      // As with a step: the keys belong to the canvas again.
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      const { clientX, clientY, buttons } = event;
      // It was let go outside, before it was held.
      if (buttons === 0) held.current = null;
      if (!held.current) return;
      const { x, y, isMoving } = held.current;
      if (!isMoving) {
        if (Math.hypot(clientX - x, clientY - y) < DRAG_AFTER) return;
        // Not before, or a double click would not reach the name.
        event.currentTarget.setPointerCapture(event.pointerId);
        // What else is selected moves too, if the box is a part of it.
        if (!isSelected) select(false);
      }
      held.current = { x: clientX, y: clientY, isMoving: true };
      nudge((clientX - x) / getZoom(), (clientY - y) / getZoom());
    },
    onPointerUp: ({ shiftKey, ctrlKey, metaKey }: PointerEvent) => {
      if (held.current && !held.current.isMoving) {
        select(shiftKey || ctrlKey || metaKey);
        held.current = null;
      }
    },
    onLostPointerCapture: () => {
      held.current = null;
      settle();
    },
  };
}

function NameField({
  name,
  onDone,
}: {
  name: string;
  onDone: (name: string) => void;
}) {
  const [typed, setTyped] = useState(name);
  const isDone = useRef(false);
  const finish = (wanted: string) => {
    if (isDone.current) return;
    isDone.current = true;
    onDone(wanted.trim());
  };
  const press = (event: KeyboardEvent) => {
    if (event.key === "Enter") finish(typed);
    else if (event.key === "Escape") finish("");
  };
  return (
    <input
      aria-label="Name of the box"
      className="steps-box-name"
      value={typed}
      maxLength={LONGEST_NAME}
      // biome-ignore lint/a11y/noAutofocus: the person has just asked to write here
      autoFocus
      onFocus={(event) => event.target.select()}
      onChange={(event) => setTyped(event.target.value)}
      onBlur={() => finish(typed)}
      onKeyDown={press}
    />
  );
}

/** The “+” of a folded box that no line leaves. It continues its last step. */
function OpenEnd({ box }: { box: WorkflowBox }) {
  const { insertAt, preloadInsertMenu } = useEditor();
  const { shown, waysFrom } = useCanvasActions();
  const isLeft = useStore(({ edges }) =>
    edges.some(
      ({ source, target }) =>
        box.steps.includes(source) && !box.steps.includes(target),
    ),
  );
  if (isLeft) return null;
  const open = ({ left, width, bottom }: DOMRect) => {
    const { nodes, edges } = shown();
    const from = (stepsIn(box, nodes) as StepNode[])
      .toSorted((a, b) => b.position.x - a.position.x)
      .flatMap((step) =>
        waysFrom(step).map((way) => ({ id: step.id, branch: way.id })),
      )
      .find(
        ({ id, branch }) =>
          !edges.some(
            ({ source, sourceHandle }) =>
              source === id && (sourceHandle ?? null) === branch,
          ),
      );
    if (from) insertAt.set({ from, x: left + width / 2, y: bottom });
  };
  return (
    <div className="open-end">
      <span className="open-line" />
      <button
        type="button"
        aria-label={`Add a step after ${box.name}`}
        className="nopan open-plus"
        onPointerEnter={preloadInsertMenu}
        onFocus={preloadInsertMenu}
        onClick={({ currentTarget }) =>
          open(currentTarget.getBoundingClientRect())
        }
      >
        <PlusIcon />
      </button>
    </div>
  );
}
