import {
  CheckIcon,
  ClockIcon,
  SkipForwardIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import type { StepState } from "./step-states";

const badges: Record<StepState, [name: string, icon: ReactNode]> = {
  initial: ["Not reached", null],
  loading: ["Running", <span key="ring" className="step-ring" />],
  success: ["Done", <CheckIcon key="done" />],
  error: ["Failed", <XIcon key="failed" />],
  waiting: ["Waiting", <ClockIcon key="waiting" />],
  skipped: ["Skipped", <SkipForwardIcon key="skipped" />],
};

/** The same in words, below the name of a step while the canvas shows a run. */
export const outcomeOf = (status: StepState) => badges[status][0];

/**
 * How a step is doing in a run, for people who cannot tell the colours apart.
 * `canvas.css` shows “Not reached” only while there is a run.
 */
export function StatusBadge({ status }: { status: StepState }) {
  const [name, icon] = badges[status];
  return (
    <span
      role="img"
      title={name}
      aria-label={name}
      className="step-badge step-status"
      data-state={status}
    >
      {icon}
    </span>
  );
}

/** Always drawn, and shown by `canvas.css`, so that selecting redraws nothing. */
export const SelectedBadge = () => (
  <span aria-hidden className="step-badge step-selected">
    <CheckIcon />
  </span>
);

/** What is missing before it can be published. */
export const ProblemBadge = ({ label }: { label: string }) => (
  <span
    role="img"
    title={label}
    aria-label={label}
    className="step-badge step-problem"
  >
    <TriangleAlertIcon />
  </span>
);
