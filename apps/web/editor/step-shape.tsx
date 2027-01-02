import { memo } from "react";
import { LIST_HEAD, LIST_WIDTH } from "./lib/canvas-metrics";

/** The outlines of a step, with its middle at 0. */

const LEFT =
  "A15 15 0 0 1 -34 14C-34 8 -27 7 -27 0C-27 -7 -34 -8 -34 -14A15 15 0 0 1 -19 -29Z";
const ROUND_LEFT = "A29 29 0 0 1 -5 -29Z";
const TIP =
  "H14C20 -29 24 -25.5 27 -20L33.5 -10C38.4 -3.5 38.4 3.5 33.5 10L27 20C24 25.5 20 29 14 29";
const TWO_TIPS =
  "H17C27 -29 37 -21 37 -14C37 -7 28 -6 28 0C28 6 37 7 37 14C37 21 27 29 17 29";

const outline = (isStart: boolean, isFork: boolean) =>
  isStart
    ? `M-5 -29${isFork ? TWO_TIPS : TIP}H-5${ROUND_LEFT}`
    : `M-19 -29${isFork ? TWO_TIPS : TIP}H-19${LEFT}`;

const IN = "M-32.4 -9.5C-30.6 -6.8 -27 -5 -27 0C-27 5 -30.6 6.8 -32.4 9.5";
const OUT = "M33.5 -10C38.4 -3.5 38.4 3.5 33.5 10";
const UPPER = "M32.6 -21.6C35.6 -19.6 37 -17 37 -14C37 -10.4 33.8 -8 31.3 -5.6";
const LOWER = "M32.6 21.6C35.6 19.6 37 17 37 14C37 10.4 33.8 8 31.3 5.6";

/** A step with one or two ways out. One path for the body keeps moving it cheap. */
export const StepShape = memo(function StepShape({
  isStart,
  isFork,
}: {
  isStart: boolean;
  isFork: boolean;
}) {
  return (
    <svg className="step-shape" viewBox="-40 -40 80 80" aria-hidden>
      <path className="step-outline" d={outline(isStart, isFork)} />
      {!isStart && <path className="step-in" d={IN} />}
      {isFork ? (
        <>
          <path className="step-out" data-way="1" d={UPPER} />
          <path className="step-out" data-way="2" d={LOWER} />
        </>
      ) : (
        <path className="step-out" d={OUT} />
      )}
    </svg>
  );
});

/** A step with a row for each way out. Its top left corner is at 0. */
export const ListShape = memo(function ListShape({
  isStart,
  height,
  colours,
  downs,
}: {
  isStart: boolean;
  height: number;
  /** One for each row. Texts, so that an equal list is not drawn again. */
  colours: string;
  /** How far below the top each row has its way out. */
  downs: string;
}) {
  const ways = colours.split(",");
  const rows = downs.split(",").map(Number);
  return (
    <svg
      className="step-list-shape"
      width={LIST_WIDTH}
      height={height}
      aria-hidden
    >
      <rect
        className="step-outline"
        width={LIST_WIDTH}
        height={height}
        rx={16}
      />
      <path
        className="step-rules"
        d={rows
          .map((down, row) =>
            row === 0 ? LIST_HEAD : ((rows[row - 1] ?? 0) + down) / 2,
          )
          .map((y) => `M9 ${y}H${LIST_WIDTH - 9}`)
          .join("")}
      />
      {!isStart && (
        <path className="step-in" d="M0 19.5C6.5 25 6.5 33 0 38.5" />
      )}
      {rows.map((y, row) => (
        <path
          key={y}
          className="step-out"
          data-way={ways[row]}
          d={`M${LIST_WIDTH} ${y - 9.5}C${LIST_WIDTH + 6.5} ${y - 4} ${LIST_WIDTH + 6.5} ${y + 4} ${LIST_WIDTH} ${y + 9.5}`}
        />
      ))}
    </svg>
  );
});
