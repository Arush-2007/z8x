"use client";

import { MiniMap, useStoreApi } from "@xyflow/react";
import { MapIcon, XIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { NODE_LABEL_MAX_WIDTH, NODE_SIZE } from "./lib/canvas-metrics";
import { type Corner, freeCorner } from "./lib/free-corner";

const SIZE = { width: 174, height: 92, margin: 22 };
/** A narrower canvas has no room beside the bar. */
const NARROWEST = 880;
/** What a step has around its box: its name, and a “+” on the right. */
const NAME_SIDE = (NODE_LABEL_MAX_WIDTH - NODE_SIZE) / 2;
const PLUS = 56;
const NAME_BELOW = 50;
const SETTLED_AFTER = 200;

/** The choice is kept for the next visit, in this browser. */
const KEPT_AS = "z8x.small-map";
const readKept = () => {
  try {
    return localStorage.getItem(KEPT_AS) !== "hidden";
  } catch {
    return true;
  }
};
const keep = (isWanted: boolean) => {
  try {
    localStorage.setItem(KEPT_AS, isWanted ? "shown" : "hidden");
  } catch {
    // It is only forgotten.
  }
};

/** The whole workflow at a glance, in a corner where it covers no step. */
export function SmallMap() {
  const corner = useFreeCorner();
  const [isWanted, setIsWanted] = useState(true);
  /** Somebody asked for it although it covers a step. */
  const [isForced, setIsForced] = useState(false);
  useEffect(() => setIsWanted(readKept()), []);
  if (corner === "narrow") return null;
  const want = (next: boolean) => {
    setIsWanted(next);
    setIsForced(next && corner === null);
    keep(next);
  };
  if (!isWanted || (corner === null && !isForced)) {
    return (
      <button
        type="button"
        className="floating-bar show-map"
        aria-label="Show map"
        title="Show map"
        onClick={() => want(true)}
      >
        <MapIcon />
      </button>
    );
  }
  return (
    <div
      className="floating-bar small-map"
      data-corner={corner ?? "bottom-right"}
    >
      <MiniMap
        pannable
        zoomable
        ariaLabel="Map of the workflow"
        maskColor="var(--map-mask)"
        nodeColor="var(--step-port)"
        nodeBorderRadius={30}
      />
      <button
        type="button"
        aria-label="Hide map"
        title="Hide map"
        onClick={() => want(false)}
      >
        <XIcon />
      </button>
    </div>
  );
}

/** Looks again a moment after the canvas or a step has moved, not on the way. */
function useFreeCorner(): Corner | "narrow" | null {
  const store = useStoreApi();
  const [corner, setCorner] = useState<Corner | "narrow" | null>("narrow");
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = () => {
      timer = undefined;
      const { nodes, transform, width, height } = store.getState();
      if (width === 0) return;
      if (width < NARROWEST) return setCorner("narrow");
      const [x, y, zoom] = transform;
      const boxes = nodes.map(({ position, measured }) => {
        const left = position.x * zoom + x;
        const top = position.y * zoom + y;
        const wide = measured?.width ?? NODE_SIZE;
        const high = measured?.height ?? NODE_SIZE;
        return {
          left: left - NAME_SIDE * zoom,
          top,
          right: left + (wide + PLUS) * zoom,
          bottom: top + high * zoom + NAME_BELOW,
        };
      });
      setCorner(freeCorner(boxes, { width, height }, SIZE));
    };
    const lookSoon = () => {
      clearTimeout(timer);
      timer = setTimeout(look, SETTLED_AFTER);
    };
    look();
    const stop = store.subscribe(lookSoon);
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, [store]);
  return corner;
}
