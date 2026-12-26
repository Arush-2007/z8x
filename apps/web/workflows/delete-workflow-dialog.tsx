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
          <AlertDialogTitle>Delete workflow?</AlertDialogTitle>
          <AlertDialogDescription className="break-words">
            &ldquo;{workflow?.name}&rdquo; and all its runs, settings and
            dashboard data will be deleted, and a run that is going stops. This
            can&rsquo;t be undone.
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
            Delete workflow
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
