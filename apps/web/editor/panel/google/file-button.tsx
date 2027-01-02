"use client";

import { ChevronDownIcon, Loader2Icon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "../../../components/ui/button";
import { cn } from "../../../lib/utils";
import type { FieldProps } from "../fields/field-props";
import { usePanel } from "../panel-context";
import { PopUp } from "../pop-up";
import type { GoogleFile } from "./picker";

/** Shows the chosen file, and opens Google's own window for choosing one. */
export function FileButton({
  kind,
  icon,
  name,
  state: { isChoosing, problem, isOtherAccount, choose },
  setting,
  control,
}: {
  /** What people call such a file. */
  kind: GoogleFile;
  icon: ReactNode;
  /** Empty before one is chosen. */
  name: string;
  state: {
    isChoosing: boolean;
    problem: string | null;
    isOtherAccount: boolean;
    choose: () => void;
  };
} & Pick<FieldProps<string>, "setting" | "control">) {
  const email = usePanel().account?.chosen?.accountName;
  return (
    <div className="space-y-2" data-problem={problem ?? undefined}>
      <PopUp problem={problem} />
      <Button
        {...control}
        type="button"
        variant="outline"
        aria-invalid={problem !== null || control["aria-invalid"]}
        aria-label={`${setting.schema.title}: ${name || "none chosen"}`}
        disabled={isChoosing}
        onClick={choose}
        className={cn(
          "h-auto min-h-9 w-full justify-between whitespace-normal rounded-xl px-3 text-left font-normal",
          !name && "text-muted-foreground",
        )}
      >
        {isChoosing ? <Loader2Icon className="size-4 animate-spin" /> : icon}
        <span className="wrap-anywhere min-w-0 flex-1">
          {name || `Select a ${kind}`}
        </span>
        <ChevronDownIcon className="size-4 opacity-50" />
      </Button>
      {problem ? (
        <p role="alert" className="sr-only">
          {problem}
        </p>
      ) : null}
      {isOtherAccount && name ? (
        <p className="break-words rounded-md border border-destructive/50 p-3 text-sm">
          Another account chose this {kind}. The step can open only what is
          chosen with its own account{email ? `, ${email}` : ""}. Choose the{" "}
          {kind} again.
        </p>
      ) : null}
    </div>
  );
}
