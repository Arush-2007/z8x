"use client";

import { Loader2Icon, PlusIcon, WorkflowIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { toast } from "../components/toast";
import { Button } from "../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog";
import { Input } from "../components/ui/input";
import { useChange } from "../lib/use-change";
import { createWorkflowAction } from "./actions";
import { LONGEST_NAME } from "./names";

export function CreateWorkflowDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [typed, setTyped] = useState("");
  const { isPending, run } = useChange();
  const name = typed.trim();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name) return;
    run(
      () => createWorkflowAction(name),
      ({ id }) => {
        toast.success(`Workflow "${name}" created`);
        router.push(`/workflows/${id}`);
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <WorkflowIcon className="size-4" />
            Name your workflow
          </DialogTitle>
          <DialogDescription>
            Give your new workflow a name to get started.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-3 pt-2">
          <Input
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            placeholder="e.g. Lead capture to Slack"
            aria-label="Name"
            maxLength={LONGEST_NAME}
            className="h-10 rounded-xl border-border/70 bg-background/80"
            disabled={isPending}
            autoFocus
          />
          <Button
            type="submit"
            size="sm"
            className="h-10 self-end rounded-full px-5"
            disabled={isPending || !name}
          >
            {isPending ? (
              <Loader2Icon className="size-4 animate-spin" />
            ) : (
              <PlusIcon className="size-4" />
            )}
            Create
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
