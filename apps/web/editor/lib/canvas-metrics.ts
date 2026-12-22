/** Steps snap to this grid, and the tidy layout puts them on it. */
export const SNAP_GRID = 10;

/** The box of a step, `size-20`. It is what React Flow measures. */
export const NODE_SIZE = 80;

/**
 * The widest that a step's name may be. The name is drawn outside the box, so
 * React Flow does not know about it. The tidy layout has to leave room for it.
 */
export const NODE_LABEL_MAX_WIDTH = 200;

/** React Flow's own limit of 0.5 would never show a large workflow as a whole. */
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 2.5;
