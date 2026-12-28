import { type PointerEvent, useRef, useState } from "react";

/**
 * Moves an item of a list with the mouse or a finger. It needs buttons beside it
 * that do the same, for people who use the keyboard.
 *
 * @param move puts an item in the place that another one has now
 */
export function useDrag(move: (from: number, to: number) => void) {
  /** Around the items, which are its children. */
  const listRef = useRef<HTMLOListElement>(null);
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);

  /** The place that the item would get here. */
  const placeAt = (y: number, from: number) => {
    const others = [...(listRef.current?.children ?? [])].filter(
      (_, index) => index !== from,
    );
    return others.filter((item) => {
      const { top, height } = item.getBoundingClientRect();
      return y > top + height / 2;
    }).length;
  };

  return {
    listRef,
    drag,
    /** For the handle of the item with this number. */
    handle: (index: number) => ({
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        setDrag({ from: index, to: index });
      },
      onPointerMove: (event: PointerEvent<HTMLElement>) => {
        if (drag?.from !== index) return;
        const to = placeAt(event.clientY, index);
        if (to !== drag.to) setDrag({ from: index, to });
      },
      onPointerUp: () => {
        if (drag?.from === index && drag.to !== index) move(index, drag.to);
        setDrag(null);
      },
      // Such as a call that comes in while a finger holds it.
      onPointerCancel: () => setDrag(null),
      onLostPointerCapture: () => setDrag(null),
    }),
  };
}

/** The same list with one item in another place. */
export function moved<Item>(items: Item[], from: number, to: number): Item[] {
  const next = [...items];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}
