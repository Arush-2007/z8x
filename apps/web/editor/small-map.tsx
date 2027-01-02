"use client";

import { useReactFlow, useStoreApi } from "@xyflow/react";
import { MapIcon, XIcon } from "lucide-react";
import { type PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { useEditor } from "./editor-context";
import { NODE_LABEL_MAX_WIDTH, NODE_SIZE } from "./lib/canvas-metrics";
import { type Corner, freeCorner } from "./lib/free-corner";
import { type MapView, mapOf } from "./lib/map-view";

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
      <Drawing />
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

/** The canvas as a person sees it, where a folded box stands for its steps. */
function useSeen() {
  const store = useStoreApi();
  const { boxView } = useEditor();
  return useMemo(
    () => ({
      store,
      seen: () => {
        const canvas = store.getState();
        return { ...canvas, ...boxView.get()?.seen(canvas) };
      },
      watch: (look: () => void) => {
        const stops = [store.subscribe(look), boxView.subscribe(look)];
        return () => {
          for (const stop of stops) stop();
        };
      },
    }),
    [store, boxView],
  );
}

/** The size of the drawing itself. */
const DRAWING = { width: 135, height: 74 };

/**
 * The drawing is changed without React, and as one path for all steps, because it
 * follows every move of the canvas and of its steps.
 */
function Drawing() {
  const { store, seen, watch } = useSeen();
  const { setCenter } = useReactFlow();
  const steps = useRef<SVGPathElement>(null);
  const lines = useRef<SVGPathElement>(null);
  const outside = useRef<SVGPathElement>(null);
  const view = useRef<MapView>(null);
  const held = useRef<{ scale: number; x: number; y: number }>(null);

  useEffect(() => {
    let frame = 0;
    const draw = () => {
      frame = 0;
      const now = mapOf(seen(), DRAWING);
      view.current = now;
      steps.current?.setAttribute("d", now.steps);
      lines.current?.setAttribute("d", now.lines);
      outside.current?.setAttribute("d", now.outside);
    };
    const drawSoon = () => {
      frame ||= requestAnimationFrame(draw);
    };
    draw();
    const stop = watch(drawSoon);
    return () => {
      stop();
      cancelAnimationFrame(frame);
    };
  }, [seen, watch]);

  const goTo = (x: number, y: number) =>
    void setCenter(x, y, { zoom: store.getState().transform[2] });
  const press = (event: PointerEvent<SVGSVGElement>) => {
    if (!view.current) return;
    const { scale, left, top } = view.current;
    const area = event.currentTarget.getBoundingClientRect();
    const x = left + (event.clientX - area.left) / scale;
    const y = top + (event.clientY - area.top) / scale;
    event.currentTarget.setPointerCapture(event.pointerId);
    // The map may get another scale on the way, but the hand does not.
    held.current = {
      scale,
      x: x - event.clientX / scale,
      y: y - event.clientY / scale,
    };
    goTo(x, y);
  };
  return (
    <svg
      className="small-map-drawing"
      role="img"
      aria-label="Map of the workflow"
      {...DRAWING}
      onPointerDown={press}
      onPointerMove={({ clientX, clientY }) => {
        if (!held.current) return;
        const { scale, x, y } = held.current;
        goTo(x + clientX / scale, y + clientY / scale);
      }}
      onLostPointerCapture={() => {
        held.current = null;
      }}
    >
      <path ref={lines} className="small-map-lines" />
      <path ref={steps} className="small-map-steps" />
      <path ref={outside} className="small-map-outside" fillRule="evenodd" />
    </svg>
  );
}

/** Looks again a moment after the canvas or a step has moved, not on the way. */
function useFreeCorner(): Corner | "narrow" | null {
  const { seen, watch } = useSeen();
  const [corner, setCorner] = useState<Corner | "narrow" | null>("narrow");
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = () => {
      timer = undefined;
      const { nodes, transform, width, height } = seen();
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
    const stop = watch(lookSoon);
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, [seen, watch]);
  return corner;
}
