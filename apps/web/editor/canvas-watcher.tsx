"use client";

import { useStoreApi } from "@xyflow/react";
import { useEffect } from "react";
import { useEditor } from "./editor-context";
import { isSameCanvas, type StepNode, toDraft } from "./lib/draft";

/**
 * Tells the session about every change to the canvas, wherever it comes from. It
 * reads React Flow's own store and draws nothing. While a step is dragged, it
 * waits for the end.
 */
export function useCanvasWatcher() {
  const { session } = useEditor();
  const store = useStoreApi<StepNode>();

  useEffect(() => {
    const now = () => ({
      nodes: store.getState().nodes,
      edges: store.getState().edges,
    });
    let seen = now();
    let isAsked = false;

    const read = () => {
      const canvas = now();
      if (canvas.nodes.some(({ dragging }) => dragging)) return;
      if (isSameCanvas(seen, canvas)) return;
      seen = canvas;
      const { nodes, edges } = canvas;
      session.commit(toDraft(nodes, edges, session.draft.inputs));
    };
    // Deleting a step changes the lines first and then the steps. It is one change.
    const readSoon = () => {
      if (isAsked) return;
      isAsked = true;
      queueMicrotask(() => {
        isAsked = false;
        read();
      });
    };
    const stop = store.subscribe(readSoon);
    session.readCanvas = read;
    return () => {
      stop();
      // The person goes to another page. The session saves the rest.
      read();
      session.readCanvas = () => {};
      void session.saver.flush();
    };
  }, [session, store]);
}
