"use client";

import { useEffect } from "react";
import { hasOpenDialog, useCanvasActions } from "./canvas-actions";
import { useEditor } from "./editor-context";
import { shouldSuppressShortcut } from "./lib/node-shortcuts";

/** Ctrl or ⌘ with S, Z, Shift+Z, Y, D and A. */
export function useEditorShortcuts() {
  const { session } = useEditor();
  const actions = useCanvasActions();

  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      const active = document.activeElement;
      if (
        shouldSuppressShortcut(
          active?.tagName,
          active instanceof HTMLElement && active.isContentEditable,
          hasOpenDialog(),
        )
      ) {
        return;
      }
      const act = {
        // It publishes nothing.
        s: () => void session.saver.flush(),
        z: event.shiftKey ? actions.redo : actions.undo,
        y: actions.redo,
        d: () => void actions.duplicate(),
        a: actions.selectAll,
      }[event.key.toLowerCase()];
      if (!act) return;
      event.preventDefault();
      act();
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, [session, actions]);
}
