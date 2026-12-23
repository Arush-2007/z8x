"use client";

import { Loader2Icon, Trash2Icon } from "lucide-react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../../components/ui/alert-dialog";
import { Button } from "../../components/ui/button";
import { events } from "./texts";

export function DiscardDialog({
  count,
  isBusy,
  onClose,
  onConfirm,
}: {
  count: number;
  isBusy: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const one = count === 1;
  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Discard {events(count)}?</AlertDialogTitle>
          <AlertDialogDescription>
            {one ? "It" : "They"} will never run, also if{" "}
            {one ? "it is" : "they are"} sent again. What {one ? "it" : "they"}{" "}
            held stays in the run history.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isBusy}>Cancel</AlertDialogCancel>
          <Button variant="destructive" disabled={isBusy} onClick={onConfirm}>
            {isBusy ? (
              <Loader2Icon className="size-4 animate-spin" />
            ) : (
              <Trash2Icon className="size-4" />
            )}
            Discard
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
