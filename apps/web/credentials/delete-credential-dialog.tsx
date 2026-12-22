"use client";

import { Loader2Icon, TrashIcon } from "lucide-react";
import { useEffect, useState } from "react";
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
import { readCredentialUsesAction } from "./actions";

type Uses = Awaited<ReturnType<typeof readCredentialUsesAction>>["uses"];

/** More names than this would push the buttons off the screen. */
const MOST_NAMES = 8;

/** Asks first, and names the workflows that would miss the login. */
export function DeleteCredentialDialog({
  credential,
  isDeleting,
  onClose,
  onConfirm,
}: {
  credential: { id: string; name: string };
  isDeleting: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const [uses, setUses] = useState<Uses | "failed" | null>(null);
  useEffect(() => {
    let isOpen = true;
    readCredentialUsesAction(credential.id).then(
      (answer) => isOpen && setUses(answer.uses),
      () => isOpen && setUses("failed"),
    );
    return () => {
      isOpen = false;
    };
  }, [credential.id]);

  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="break-words">
            Delete &ldquo;{credential.name}&rdquo;?
          </AlertDialogTitle>
          <AlertDialogDescription>
            {uses === null
              ? "Looking for the workflows that use it…"
              : uses === "failed"
                ? "The workflows that use it could not be read. Check your connection, close this and try again."
                : uses.length === 0
                  ? "No workflow uses it. This cannot be undone."
                  : "These workflows use it. Their steps with this login will fail until you choose another one. This cannot be undone."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {Array.isArray(uses) && uses.length > 0 ? (
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {uses.slice(0, MOST_NAMES).map(({ name, isLive }, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: two workflows may have the same name
              <li key={index} className="break-words">
                {name}
                {isLive ? (
                  <span className="text-muted-foreground"> (published)</span>
                ) : null}
              </li>
            ))}
            {uses.length > MOST_NAMES ? (
              <li>and {uses.length - MOST_NAMES} more</li>
            ) : null}
          </ul>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={isDeleting || !Array.isArray(uses)}
            onClick={onConfirm}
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
