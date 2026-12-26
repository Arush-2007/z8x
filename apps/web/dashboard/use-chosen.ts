"use client";

import { useSearchParams } from "next/navigation";
import { changed } from "./address";

/**
 * A list in the address of the page, such as the lines that are open. A change is
 * shown at once and asks the server for nothing.
 */
export function useChosen(
  name: "open" | "way",
): [string[], (chosen: string[]) => void] {
  const query = useSearchParams();
  return [
    query.getAll(name),
    (chosen) =>
      window.history.replaceState(
        null,
        "",
        changed(new URLSearchParams(window.location.search), {
          [name]: chosen,
        }),
      ),
  ];
}
