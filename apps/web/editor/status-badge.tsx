import { CheckIcon, ClockIcon, SkipForwardIcon, XIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { StepState } from "./step-states";

const badges: Partial<Record<StepState, [name: string, icon: ReactNode]>> = {
  loading: ["Running", <span key="ring" className="step-ring" />],
  success: ["Done", <CheckIcon key="done" />],
  error: ["Failed", <XIcon key="failed" />],
  waiting: ["Waiting", <ClockIcon key="waiting" />],
  skipped: ["Skipped", <SkipForwardIcon key="skipped" />],
};

/** How a step is doing in a run, for people who cannot tell the colours apart. */
export function StatusBadge({ status }: { status: StepState }) {
  const badge = badges[status];
  if (!badge) return null;
  const [name, icon] = badge;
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
