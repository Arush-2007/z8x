"use client";

import { useReactFlow } from "@xyflow/react";
import { useEffect } from "react";
import { FIT_VIEW, hasOpenDialog, useCanvasActions } from "./canvas-actions";
import { useEditor } from "./editor-context";
import { shouldSuppressShortcut } from "./lib/node-shortcuts";

/** How steps are named in the clipboard, so that no other page takes them. */
const COPIED_STEPS = "application/x-guideboard-steps";

const ARROWS: Record<string, [x: number, y: number]> = {
  arrowleft: [-1, 0],
  arrowright: [1, 0],
  arrowup: [0, -1],
  arrowdown: [0, 1],
};

/** The keys of the canvas, and copying between workflows. */
export function useEditorShortcuts() {
  const { session, isFindOpen, openStep } = useEditor();
  const actions = useCanvasActions();
  const { zoomIn, zoomOut, zoomTo, fitView, screenToFlowPosition } =
    useReactFlow();

  // biome-ignore lint/correctness/useExhaustiveDependencies: React Flow's functions do the same in every render
  useEffect(() => {
    /** Somebody writes, or a dialog is open. */
    const isElsewhere = () => {
      const active = document.activeElement;
      return shouldSuppressShortcut(
        active?.tagName,
        active instanceof HTMLElement && active.isContentEditable,
        hasOpenDialog(),
      );
    };
    const hasSelected = () => actions.shown().nodes.some((n) => n.selected);

    const withControl = (key: string, isShift: boolean) =>
      ({
        // It publishes nothing.
        s: () => void session.saver.flush(),
        z: isShift ? actions.redo : actions.undo,
        y: actions.redo,
        d: actions.duplicate,
        a: () => actions.selectOnly(() => true),
        f: () => isFindOpen.set(true),
      })[key];
    const alone = (key: string, isShift: boolean) => {
      const active = document.activeElement;
      // Not a button in it, such as its “+”.
      const step = active?.matches(".react-flow__node")
        ? active.getAttribute("data-id")
        : null;
      const isOnCanvas =
        active === document.body || active?.closest(".react-flow");
      const arrow = ARROWS[key];
      if (arrow) {
        if (!isOnCanvas || !hasSelected()) return;
        const [x, y] = arrow;
        const by = isShift ? 10 : 1;
        return () => actions.nudge(x * by, y * by);
      }
      const view = { duration: 300 };
      return {
        "+": () => void zoomIn(),
        "=": () => void zoomIn(),
        "-": () => void zoomOut(),
        0: () => void fitView({ ...FIT_VIEW, ...view }),
        1: () => void zoomTo(1, view),
        enter: step ? () => openStep.set(step) : undefined,
        " ":
          step && isShift
            ? () =>
                actions.selectOnly(
                  ({ id, selected = false }) => (id === step) !== selected,
                )
            : undefined,
        escape: isOnCanvas ? () => actions.selectOnly(() => false) : undefined,
      }[key];
    };
    const press = (event: KeyboardEvent) => {
      if (event.altKey || isElsewhere()) return;
      const act = (event.ctrlKey || event.metaKey ? withControl : alone)(
        event.key.toLowerCase(),
        event.shiftKey,
      );
      if (!act) return;
      event.preventDefault();
      // React Flow would do something else with it.
      event.stopPropagation();
      act();
    };

    let pointer: { x: number; y: number } | null = null;
    const point = ({ clientX: x, clientY: y, target }: PointerEvent) => {
      const isOver = target instanceof Element && target.closest(".react-flow");
      pointer = isOver ? { x, y } : null;
    };
    const copy = (event: ClipboardEvent) => {
      // Somebody copies a text of the page.
      if (isElsewhere() || !getSelection()?.isCollapsed) return;
      const steps = actions.copied();
      if (!steps) return;
      event.clipboardData?.setData(COPIED_STEPS, steps);
      event.preventDefault();
    };
    const paste = (event: ClipboardEvent) => {
      const text = event.clipboardData?.getData(COPIED_STEPS);
      if (!text || isElsewhere()) return;
      event.preventDefault();
      void actions.paste(text, pointer && screenToFlowPosition(pointer));
    };

    const stop = new AbortController();
    const { signal } = stop;
    // Before React Flow hears of a key.
    window.addEventListener("keydown", press, { capture: true, signal });
    window.addEventListener("keyup", actions.settle, { signal });
    window.addEventListener("blur", actions.settle, { signal });
    window.addEventListener("pointermove", point, { signal });
    window.addEventListener("copy", copy, { signal });
    window.addEventListener("paste", paste, { signal });
    return () => {
      actions.settle();
      stop.abort();
    };
  }, [session, actions, isFindOpen, openStep]);
}
