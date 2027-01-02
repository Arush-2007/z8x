/**
 * The sizes of what is on the canvas, at 100% zoom. A saved place is the top left
 * corner of a box of 80 × 80, and the shape of a step lies in its middle.
 */
export const NODE_SIZE = 80;

/** Half of the box: the lines of a step come in and go out at this height. */
export const MIDDLE = NODE_SIZE / 2;

/** From the middle of a step to where a line comes in, and where it goes out. */
export const WAY_IN = -27;
export const WAY_OUT = 37;
/** With two ways out, how far above and below the middle they are. */
export const FORK = 14;

/** From the top of the box to the top of the shape. */
export const SHAPE_TOP = MIDDLE - 29;
/** From the left of the box to the left of the shape. */
export const SHAPE_LEFT = MIDDLE - 34;

/** A step with three or more ways out is a list, with a row for each. */
export const LIST_WIDTH = 160;
export const LIST_HEAD = 58;
/** The least from one way out of a list to the next. */
export const LIST_ROW = 36;
/** The same space on the right as on the left. */
export const LIST_BOX_WIDTH = SHAPE_LEFT + LIST_WIDTH + SHAPE_LEFT;

/**
 * The widest that a step's name may be. The name is drawn outside the box, so
 * React Flow does not know about it. The tidy layout has to leave room for it.
 */
export const NODE_LABEL_MAX_WIDTH = 160;

/** From one step to the next one in a row: both names, and space for the line. */
export const STEP_PITCH = NODE_LABEL_MAX_WIDTH + 60;

/** From one row to the next: the box, its name and its kind, and space. */
export const ROW_PITCH = NODE_SIZE + 52 + 28;
/** The same for a step whose texts are known. They still fit when they grow. */
export const CLOSE_PITCH = 140;
/** Beside a list, where a short name has room to stay in one line. */
export const LIST_PITCH = 110;

/** React Flow's own limit of 0.5 would never show a large workflow as a whole. */
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 2.5;
