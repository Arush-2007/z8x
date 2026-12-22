"use client";

import { Loader2Icon, TrashIcon } from "lucide-react";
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

export function DeleteWorkflowDialog<Workflow extends { name: string }>({
  workflow,
  isDeleting,
  onClose,
  onConfirm,
}: {
  /** The workflow to ask about. Null keeps the dialog closed. */
  workflow: Workflow | null;
  isDeleting: boolean;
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
          <AlertDialogTitle className="break-words">
            Delete &ldquo;{workflow?.name}&rdquo;?
          </AlertDialogTitle>
          <AlertDialogDescription>
            Its run history is deleted too, and a run that is going stops. This
            cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={isDeleting}
            onClick={() => workflow && onConfirm(workflow)}
          >
            {isDeleting ? (
              <Loader2Icon className="size-4 animate-spin" />
            ) : (
              <TrashIcon className="size-4" />
            )}
            Delete
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
