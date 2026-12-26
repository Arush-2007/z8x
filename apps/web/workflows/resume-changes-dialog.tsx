"use client";

import { PlayIcon } from "lucide-react";
import Link from "next/link";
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
import { PAUSE_TEXTS } from "../editor/pause/texts";

/** Only the editor can publish, because it shows what is still wrong. */
export function ResumeChangesDialog({
  workflowId,
  name,
  onClose,
  onResume,
}: {
  workflowId: string;
  name: string;
  onClose: () => void;
  onResume: () => void;
}) {
  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="break-words">
            Resume &ldquo;{name}&rdquo; without your changes?
          </AlertDialogTitle>
          <AlertDialogDescription>
            {PAUSE_TEXTS.changesNotPublished} You can publish them in the editor
            first.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <Button asChild variant="outline">
            <Link href={`/workflows/${workflowId}`}>Open editor</Link>
          </Button>
          <Button onClick={onResume}>
            <PlayIcon />
            Resume without them
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
