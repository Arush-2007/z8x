import { CircleAlertIcon, CircleCheckIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

export const RED_TEXT = "text-red-700 dark:text-red-400";

/** A coloured box: something needs the person, or was put right. */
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

/** One red line, right below what it is about. */
export function ProblemLine({
  children,
  ...others
}: {
  children: ReactNode;
  id?: string;
  /** For one that comes after something the person did. */
  role?: "alert";
  "data-slot"?: string;
}) {
  return (
    <p
      {...others}
      className={cn("flex gap-1.5 text-[13px] leading-5", RED_TEXT)}
    >
      <CircleAlertIcon aria-hidden className="mt-[3px] size-3.5 shrink-0" />
      <span className="wrap-anywhere min-w-0">{children}</span>
    </p>
  );
}

/** What is wrong with a field, below it. */
export function Messages({
  id,
  messages,
}: {
  id?: string;
  messages: string[];
}) {
  if (messages.length === 0) return null;
  return (
    <div id={id} className="space-y-1">
      {messages.map((message) => (
        <ProblemLine key={message} data-slot="form-message">
          {message}
        </ProblemLine>
      ))}
    </div>
  );
}

/** Everything that is wrong, at the top. Each line leads to its field. */
export function AllMessages({
  problems,
  onGoTo,
}: {
  /** By the place of the field, or null for what belongs to none. */
  problems: Map<string | null, string[]>;
  onGoTo: (place: string) => void;
}) {
  const all = [...problems].flatMap(([place, messages]) =>
    messages.map((message) => ({ place, message })),
  );
  if (all.length < 2) return null;
  return (
    <div data-slot="form-messages">
      <Notice title={`Fix ${all.length} problems before saving`}>
        <ul className="space-y-1 pt-0.5">
          {all.map(({ place, message }) => (
            <li key={`${place} ${message}`}>
              {place === null ? (
                message
              ) : (
                <button
                  type="button"
                  className="rounded-sm text-left underline underline-offset-3 outline-none hover:no-underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
                  onClick={() => onGoTo(place)}
                >
                  {message}
                </button>
              )}
            </li>
          ))}
        </ul>
      </Notice>
    </div>
  );
}
