import { CircleAlertIcon, CircleCheckIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../../../lib/utils";

export const RED_TEXT = "text-red-700 dark:text-red-400";

/** A coloured box: something is wrong with the sheet, or was put right. */
export function Notice({
  isGood = false,
  title,
  children,
}: {
  isGood?: boolean;
  title: ReactNode;
  children?: ReactNode;
}) {
  const Icon = isGood ? CircleCheckIcon : CircleAlertIcon;
  return (
    <div
      role={isGood ? "status" : "alert"}
      className={cn(
        "flex gap-2.5 rounded-lg p-3 text-[13px] leading-5",
        isGood
          ? "bg-green-500/10 text-green-800 dark:text-green-400"
          : ["bg-red-500/10", RED_TEXT],
      )}
    >
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <div className="wrap-anywhere min-w-0 space-y-0.5">
        <div className="font-medium">{title}</div>
        {children}
      </div>
    </div>
  );
}

/** One line under a field that names a column which is gone. */
export function MissingNote({ children }: { children: ReactNode }) {
  return (
    <p className={cn("flex gap-1.5 text-xs", RED_TEXT)}>
      <CircleAlertIcon aria-hidden className="mt-px size-3.5 shrink-0" />
      <span className="wrap-anywhere min-w-0">{children}</span>
    </p>
  );
}
