import { useEffect, useRef } from "react";
import { useEditor } from "./editor-context";

const STAYS = 150;

/** Keeps the toolbar of a step while the pointer crosses the gap to it. */
export function useHoveredStep() {
  const { hoveredStep } = useEditor();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return {
    enter: (id: string, buttons: number) => {
      clearTimeout(timer.current);
      // Somebody drags something over it.
      if (buttons === 0) hoveredStep.set(id);
    },
    leave: () => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => hoveredStep.set(null), STAYS);
    },
  };
}
