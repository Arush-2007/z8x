import type { ReactNode } from "react";
import { cn } from "../lib/utils";
import type { StepState } from "./step-states";

/** Around a step while it runs, in blue and turning. */
const LoadingBorder = () => (
  <div className="absolute -left-[2px] -top-[2px] h-[calc(100%+4px)] w-[calc(100%+4px)]">
    <div className="absolute inset-0 overflow-hidden rounded-[18px]">
      <div className="absolute top-1/2 left-1/2 aspect-square w-[140%] -translate-1/2 animate-[spin_2s_linear_infinite] rounded-full bg-[conic-gradient(from_0deg_at_50%_50%,_rgba(42,67,233,0.5)_0deg,_rgba(42,138,246,0)_360deg)]" />
    </div>
  </div>
);

const StatusBorder = ({ className }: { className: string }) => (
  <div
    className={cn(
      "absolute -left-[2px] -top-[2px] h-[calc(100%+4px)] w-[calc(100%+4px)] rounded-[18px] border-3",
      className,
    )}
  />
);

const borders: Partial<Record<StepState, ReactNode>> = {
  loading: <LoadingBorder />,
  success: <StatusBorder className="border-green-700/50" />,
  error: <StatusBorder className="border-red-700/50" />,
  waiting: <StatusBorder className="border-amber-600/50" />,
};

/** Draws how a step is doing around its box. */
export const NodeStatusIndicator = ({
  status,
  children,
}: {
  status: StepState;
  children: ReactNode;
}) => (
  <>
    {borders[status]}
    {children}
  </>
);
