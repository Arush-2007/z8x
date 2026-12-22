"use client";

import { CopyIcon, Loader2Icon } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { Button } from "../components/ui/button";
import { Checkbox } from "../components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog";
import { Label } from "../components/ui/label";

const HIDDEN_KEY = "notice_dismissed:workflow_copy";

export const isCopyNoticeHidden = () =>
  localStorage.getItem(HIDDEN_KEY) === "1";

/** Explains, until it is switched off, that a copy does not run by itself. */
export function CopyNoticeDialog<Workflow extends { name: string }>({
  workflow,
  isCopying,
  onClose,
  onConfirm,
}: {
  /** The workflow about to be copied. Null keeps the dialog closed. */
  workflow: Workflow | null;
  isCopying: boolean;
  onClose: () => void;
  onConfirm: (workflow: Workflow) => void;
}) {
  const [isHidden, setIsHidden] = useState(false);
  const checkboxId = useId();
  const name = workflow?.name;

  const confirm = () => {
    if (!workflow) return;
    if (isHidden) localStorage.setItem(HIDDEN_KEY, "1");
    onConfirm(workflow);
  };

  return (
    <Dialog
      open={workflow !== null}
      onOpenChange={(open) => !open && onClose()}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CopyIcon className="size-4" />
            About copying a workflow
          </DialogTitle>
          <DialogDescription>
            How the copy of &ldquo;{name}&rdquo; will behave.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3 pt-1 text-sm text-muted-foreground">
          <p>
            The copy gets every node, connection and setting from the original.
            It&apos;s named after it and numbered &mdash;{" "}
            <Strong>{name}.2</Strong>, then <Strong>.3</Strong>, and so on for
            each further copy.
          </p>
          <p>
            <Strong>The copy is not published.</Strong> Its triggers &mdash;
            schedules, webhooks and forms &mdash; won&apos;t run until you open
            the copy and publish it. That way copying a live automation
            doesn&apos;t silently start running it twice.
          </p>
          <p>
            So it&apos;s marked <Strong>Not published</Strong> in this list
            until you publish it once. A webhook trigger gets its own new
            address then; it never shares the original&apos;s.
          </p>
        </div>
        <DialogFooter className="pt-2 sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Checkbox
              id={checkboxId}
              checked={isHidden}
              onCheckedChange={(checked) => setIsHidden(checked === true)}
            />
            <Label
              htmlFor={checkboxId}
              className="cursor-pointer text-sm font-normal text-muted-foreground"
            >
              Don&apos;t show this again
            </Label>
          </div>
          <Button
            size="sm"
            className="rounded-full px-5"
            disabled={isCopying}
            onClick={confirm}
          >
            {isCopying ? (
              <Loader2Icon className="size-4 animate-spin" />
            ) : (
              <CopyIcon className="size-4" />
            )}
            Copy workflow
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const Strong = ({ children }: { children: ReactNode }) => (
  <span className="font-medium text-foreground">{children}</span>
);
