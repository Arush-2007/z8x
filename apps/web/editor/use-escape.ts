import { useEffect } from "react";

/** Closes what lies over the canvas, before the canvas hears of the key. */
export function useEscape(close: () => void) {
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      close();
    };
    window.addEventListener("keydown", press, true);
    return () => window.removeEventListener("keydown", press, true);
  }, [close]);
}
