"use client";

import { type EdgeProps, useStore } from "@xyflow/react";
import { useEffect, useRef, useState } from "react";
import { later } from "../components/later";
import { useEditor } from "./editor-context";
import type { StepNode } from "./lib/draft";
import { firstTurn, isAlmostLevel, routeOf } from "./lib/route";
import { halfNameOf } from "./lib/shown-name";
import { useValue } from "./lib/value";
import { shapeOf, type Way, waysOf } from "./lib/ways";

export const LineToolbar = later(() =>
  import("./line-toolbar").then((loaded) => loaded.LineToolbar),
);

/** How long the buttons stay when the pointer leaves, so that it can reach them. */
const STAYS = 150;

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
  // It may begin or end at a folded box instead.
  const ends = useValue(useEditor().boxView, (view) => view?.lines[id]);
  const from = ends?.from ?? { x: sourceX, y: sourceY };
  const to = ends?.to ?? { x: targetX, y: targetY };
  const isJunction = isShared && !ends?.from;
  const route = routeOf({
    from,
    to,
    turnAfter:
      !ends?.from && (isShared || !isAlmostLevel(from, to))
        ? turnAfter
        : undefined,
    isShared: isJunction,
    nameAtEnd: ends?.to ? 0 : nameAtEnd,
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
  const isTaken = useValue(
    useEditor().stepStates,
    (states) =>
      states[source] === "success" &&
      !["initial", "skipped"].includes(states[target] ?? "initial"),
  );
  const hasToolbar = (isOver || isOnlyOne) && !isChosen;
  const isActive = hasToolbar || isChosen || Boolean(selected);

  return (
    <g
      className="step-line"
      data-way={way?.colour}
      data-taken={isTaken || undefined}
      data-active={isActive || undefined}
    >
      <path className="react-flow__edge-path" d={route.path} />
      {isJunction && <circle cx={route.turn.x} cy={route.turn.y} r={3.5} />}
      {way?.name && !isActive && !ends?.from && (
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
        d={isJunction ? route.pathAfterTurn : route.path}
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
  ) =>
    data ? waysOf(saved[id] ?? newStepBranchesOf(data), [drawn], data) : [];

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
