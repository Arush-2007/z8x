"use client";

import type { WorkflowBox } from "@z8x/core/contracts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../components/ui/alert-dialog";
import { buttonVariants } from "../components/ui/button";
import { useCanvasActions } from "./canvas-actions";
import { countOf } from "./lib/boxes";
import { useOfferUndo } from "./use-offer-undo";

/** What is deleted if the person says yes. */
export interface Deletion {
  nodes: { id: string }[];
  edges: { id: string }[];
  boxes: WorkflowBox[];
}

/** Asks before steps are deleted that are in a box, where not all are seen. */
export function DeletionDialog({
  nodes,
  edges,
  boxes,
  onClose,
}: Deletion & { onClose: () => void }) {
  const { shown, show } = useCanvasActions();
  const offerUndo = useOfferUndo();
  const gone = new Set(nodes.map(({ id }) => id));
  const whole = boxes.filter(({ steps }) => steps.every((id) => gone.has(id)));
  const [box] = whole;
  // Exactly one box, or a larger part of the workflow.
  const name = box?.steps.length === gone.size ? `“${box.name}”` : null;
  const remove = () => {
    const lines = new Set(edges.map(({ id }) => id));
    const canvas = shown();
    show({
      nodes: canvas.nodes.filter(({ id }) => !gone.has(id)),
      edges: canvas.edges.filter(({ id }) => !lines.has(id)),
    });
    offerUndo(`${name ?? countOf(gone.size)} deleted`);
  };
  return (
    <AlertDialog open onOpenChange={(isOpen) => isOpen || onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {name
              ? `Delete ${name} with its ${countOf(gone.size)}?`
              : `Delete ${countOf(gone.size)}?`}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {name
              ? "The steps in the box are deleted with their settings and lines. To remove only the box, choose Ungroup."
              : "Some of them are in folded boxes. They are deleted with their settings and lines."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            className={buttonVariants({ variant: "destructive" })}
            onClick={remove}
          >
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
