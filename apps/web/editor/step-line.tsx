"use client";

import {
  type EdgeProps,
  EdgeToolbar,
  useReactFlow,
  useStore,
} from "@xyflow/react";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useEditor } from "./editor-context";
import type { StepNode } from "./lib/draft";
import { firstTurn, isAlmostLevel, type Route, routeOf } from "./lib/route";
import { halfNameOf } from "./lib/shown-name";
import { useValue } from "./lib/value";
import { shapeOf, type Way, waysOf } from "./lib/ways";

/** How long the buttons stay when the pointer leaves, so that it can reach them. */
const STAYS = 150;
/** On the screen: the buttons, and some of the line on both sides. */
const TOOLBAR_SPACE = 170;
/** From a line to above the steps that it joins. */
const ABOVE_STEPS = 36;
/** From a line to below the texts of the steps that it joins. */
const BELOW_LINE = 72;

/**
 * A line between two steps, with the name of its way out. The buttons are drawn
 * only while the pointer is on it or it is selected.
 */
export function StepLine(line: EdgeProps) {
  const { id, source, target, sourceHandleId = null, selected } = line;
  const { sourceX, sourceY, targetX, targetY } = line;
  const { way, turnAfter, nameAtEnd, isShared } = useEnds({
    source,
    target,
    branch: sourceHandleId,
    isDown: targetY > sourceY,
  });
  const from = { x: sourceX, y: sourceY };
  const to = { x: targetX, y: targetY };
  const route = routeOf({
    from,
    to,
    turnAfter: isShared || !isAlmostLevel(from, to) ? turnAfter : undefined,
    isShared,
    nameAtEnd,
  });
  const { isOver, overProps, leave } = useOver();
  // While the small list for this line is open, the line stays marked.
  const isChosen = useValue(
    useEditor().insertAt,
    (at) => at !== null && "lineId" in at && at.lineId === id,
  );
  // The steps that are selected have their own buttons.
  const isOnlyOne = useStore(
    ({ nodes, edges }) =>
      Boolean(selected) &&
      !nodes.some((node) => node.selected) &&
      edges.every((edge) => !edge.selected || edge.id === id),
  );
  const hasToolbar = (isOver || isOnlyOne) && !isChosen;
  const isActive = hasToolbar || isChosen || Boolean(selected);

  return (
    <g
      className="step-line"
      data-way={way?.colour}
      data-active={isActive || undefined}
    >
      <path className="react-flow__edge-path" d={route.path} />
      {isShared && <circle cx={route.turn.x} cy={route.turn.y} r={3.5} />}
      {way?.name && !isActive && (
        <text
          className="way-name"
          x={sourceX + 9}
          y={way.isLower ? sourceY + 17 : sourceY - 9}
        >
          {way.name}
        </text>
      )}
      {/* The thin line is hard to hit, so this wide one takes the pointer. Where
          several lines lie on each other, nobody could say which one is meant. */}
      <path
        className="line-target"
        d={isShared ? route.pathAfterTurn : route.path}
        {...overProps}
      />
      {hasToolbar && (
        <LineToolbar
          id={id}
          route={route}
          name={way?.name}
          overProps={overProps}
          onDone={leave}
        />
      )}
    </g>
  );
}

function useOver() {
  const [isOver, setIsOver] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return {
    isOver,
    leave: () => setIsOver(false),
    overProps: {
      onMouseEnter: (event: React.MouseEvent) => {
        clearTimeout(timer.current);
        // Somebody drags something over it.
        if (event.buttons === 0) setIsOver(true);
      },
      onMouseLeave: () => {
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setIsOver(false), STAYS);
      },
    },
  };
}

/** What the line has to know about the two steps that it joins. */
function useEnds({
  source,
  target,
  branch,
  isDown,
}: {
  source: string;
  target: string;
  branch: string | null;
  isDown: boolean;
}) {
  const { session, newStepBranchesOf } = useEditor();
  const dataOf =
    (id: string) => (state: { nodeLookup: Map<string, unknown> }) =>
      (state.nodeLookup.get(id) as StepNode | undefined)?.data;
  const from = useStore(dataOf(source));
  const to = useStore(dataOf(target));
  const isShared = useStore(
    ({ connectionLookup }) =>
      (connectionLookup.get(
        `${source}-source${branch === null ? "" : `-${branch}`}`,
      )?.size ?? 0) > 1,
  );
  const saved = useValue(session.check, ({ branches }) => branches);
  const waysFrom = (
    id: string,
    data: StepNode["data"] | undefined,
    drawn: string | null,
  ) => (data ? waysOf(saved[id] ?? newStepBranchesOf(data), [drawn]) : []);

  const ways = waysFrom(source, from, branch);
  const index = Math.max(
    0,
    ways.findIndex(({ id }) => id === branch),
  );
  const isFork = shapeOf(ways) === "fork";
  // A list has the names in its rows.
  const way: (Way & { isLower: boolean }) | undefined = ways[index] && {
    ...ways[index],
    name: isFork ? ways[index].name : "",
    isLower: isFork && index === 1,
  };
  return {
    way,
    isShared,
    turnAfter: from
      ? firstTurn({ name: from.name, ways, index, isDown, isShared })
      : undefined,
    nameAtEnd:
      to && shapeOf(waysFrom(target, to, null)) !== "list"
        ? halfNameOf(to.name)
        : 0,
  };
}

/** Insert a step, or delete the line. It keeps its size at every zoom. */
function LineToolbar({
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
                y: bottom + (fits ? 0 : (ABOVE_STEPS + BELOW_LINE) * zoom),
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
