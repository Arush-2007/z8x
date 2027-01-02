"use client";

import { EdgeToolbar, useReactFlow, useStore } from "@xyflow/react";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { useEffect } from "react";
import { useEditor } from "./editor-context";
import type { Route } from "./lib/route";

/** On the screen: the buttons, and some of the line on both sides. */
const TOOLBAR_SPACE = 170;
/** From a line to above the steps that it joins. */
const ABOVE_STEPS = 36;
/** From a line to the texts of the steps that it joins, and their height. */
const TO_TEXTS = 40;
const TEXTS = 32;

/** Insert a step, or delete the line. It keeps its size at every zoom. */
export function LineToolbar({
  id,
  route: { level },
  name,
  overProps,
  onDone,
}: {
  id: string;
  route: Route;
  name: string | undefined;
  overProps: object;
  onDone: () => void;
}) {
  const { insertAt, isLineOpen, preloadInsertMenu } = useEditor();
  useEffect(() => {
    isLineOpen.set(true);
    return () => isLineOpen.set(false);
  }, [isLineOpen]);
  const { deleteElements } = useReactFlow();
  const zoom = useStore(({ transform }) => transform[2]);
  const length = Math.abs(level.to - level.from) * zoom;
  const fits = length >= TOOLBAR_SPACE;
  return (
    <EdgeToolbar
      edgeId={id}
      isVisible
      x={(level.from + level.to) / 2}
      y={level.y}
      alignY={fits ? "center" : "bottom"}
      // Only the buttons take the pointer, and not the space around them.
      style={{ pointerEvents: "none" }}
    >
      <div
        className="line-toolbar-area"
        style={fits ? undefined : { marginBottom: ABOVE_STEPS * zoom }}
        {...overProps}
      >
        {!fits && (
          // The pointer crosses it to the buttons. It covers no step beside it.
          <span
            className="line-bridge"
            style={{ width: length, height: ABOVE_STEPS * zoom }}
          />
        )}
        {name && <span className="way-name">{name}</span>}
        <div className="floating-bar line-toolbar nodrag nopan">
          <button
            type="button"
            className="line-insert"
            onPointerEnter={preloadInsertMenu}
            onFocus={preloadInsertMenu}
            onClick={(event) => {
              // It must not select the line, or the Delete key would remove it.
              event.stopPropagation();
              const { left, width, bottom } =
                event.currentTarget.getBoundingClientRect();
              insertAt.set({
                lineId: id,
                x: left + width / 2,
                // Below the names of the steps.
                y:
                  bottom + (fits ? 0 : (ABOVE_STEPS + TO_TEXTS) * zoom + TEXTS),
              });
              onDone();
            }}
          >
            <PlusIcon /> Insert
          </button>
          <span className="bar-rule" />
          <button
            type="button"
            className="bar-button is-delete"
            aria-label="Delete connection"
            title="Delete connection"
            onClick={() => void deleteElements({ edges: [{ id }] })}
          >
            <Trash2Icon />
          </button>
        </div>
      </div>
    </EdgeToolbar>
  );
}
