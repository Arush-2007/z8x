"use client";

import { type ConnectionLineComponentProps, useStoreApi } from "@xyflow/react";
import { CheckIcon, XIcon } from "lucide-react";
import { reasonAgainst } from "./connection-rule";
import { useEditor } from "./editor-context";
import type { StepNode } from "./lib/draft";
import { routeOf } from "./lib/route";

/** A line while a person draws it. It says whether it may end where it is. */
export function DrawnLine({
  fromNode,
  fromHandle,
  fromX,
  fromY,
  toX,
  toY,
  toNode,
  connectionStatus,
}: ConnectionLineComponentProps<StepNode>) {
  const editor = useEditor();
  const store = useStoreApi<StepNode>();
  const isBackwards = fromHandle.type === "target";
  const [from, to] = [
    { x: fromX, y: fromY },
    { x: toX, y: toY },
  ];
  const { path } = routeOf({
    ...(isBackwards ? { from: to, to: from } : { from, to }),
    turnAfter: 28,
    nameAtEnd: 0,
  });
  const reason =
    connectionStatus === "invalid" && toNode
      ? reasonAgainst(
          isBackwards
            ? { source: toNode.id, target: fromNode.id }
            : { source: fromNode.id, target: toNode.id },
          editor,
          store.getState(),
        )
      : null;
  const text = connectionStatus === "valid" ? "Release to connect" : reason;
  return (
    <g className="drawn-line" data-state={connectionStatus}>
      <path d={path} />
      {text && (
        <foreignObject x={toX - 160} y={toY + 42} width={320} height={40}>
          <p role="status">
            <span>
              {connectionStatus === "valid" ? <CheckIcon /> : <XIcon />}
              {text}
            </span>
          </p>
        </foreignObject>
      )}
    </g>
  );
}
