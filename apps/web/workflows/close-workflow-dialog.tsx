"use client";

import { ArchiveIcon, Loader2Icon } from "lucide-react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../components/ui/alert-dialog";
import { Button } from "../components/ui/button";

export function CloseWorkflowDialog<Workflow extends { name: string }>({
  workflow,
  isClosing,
  onClose,
  onConfirm,
}: {
  /** The workflow to ask about. Null keeps the dialog closed. */
  workflow: Workflow | null;
  isClosing: boolean;
  onClose: () => void;
  onConfirm: (workflow: Workflow) => void;
}) {
  return (
    <AlertDialog
      open={workflow !== null}
      onOpenChange={(open) => !open && onClose()}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Close workflow?</AlertDialogTitle>
          <AlertDialogDescription className="break-words">
            &ldquo;{workflow?.name}&rdquo; will never run again, and a run that
            is going stops. You can still view its dashboard in Closed. This
            can&rsquo;t be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isClosing}>Cancel</AlertDialogCancel>
          <Button
            disabled={isClosing}
            onClick={() => workflow && onConfirm(workflow)}
          >
            {isClosing ? (
              <Loader2Icon className="animate-spin" />
            ) : (
              <ArchiveIcon />
            )}
            Close workflow
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
