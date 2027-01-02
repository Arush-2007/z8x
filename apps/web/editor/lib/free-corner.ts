/** Where the small map can lie without covering a step. */

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export type Corner = "bottom-right" | "bottom-left" | "top-right";

const CORNERS: Corner[] = ["bottom-right", "bottom-left", "top-right"];

/** The first corner that no box reaches, or null if each has one. */
export function freeCorner(
  boxes: Box[],
  canvas: { width: number; height: number },
  map: { width: number; height: number; margin: number },
): Corner | null {
  const free = CORNERS.find((corner) => {
    const place = placeOf(corner, canvas, map);
    return !boxes.some(
      (box) =>
        box.left < place.right &&
        box.right > place.left &&
        box.top < place.bottom &&
        box.bottom > place.top,
    );
  });
  return free ?? null;
}

function placeOf(
  corner: Corner,
  canvas: { width: number; height: number },
  { width, height, margin }: { width: number; height: number; margin: number },
): Box {
  const left = corner.endsWith("left") ? margin : canvas.width - margin - width;
  const top = corner.startsWith("top")
    ? margin
    : canvas.height - margin - height;
  return { left, top, right: left + width, bottom: top + height };
}
