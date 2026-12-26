"use client";

import type { ReactNode } from "react";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";

/** The popup of `LongText`. */
export function LongTextDialog({
  title,
  button,
  onClose,
  children,
}: {
  title: string;
  /** The dots, which get the focus back. */
  button: HTMLElement | null;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    // For React it is still inside of what is around the text, such as a link.
    // biome-ignore lint/a11y/noStaticElementInteractions: it only stops clicks
    // biome-ignore lint/a11y/useKeyWithClickEvents: it only stops clicks
    <span onClick={(event) => event.stopPropagation()}>
      <Dialog open onOpenChange={(open) => open || onClose()}>
        <DialogContent
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            button?.focus();
          }}
        >
          <DialogHeader className="items-start text-left">
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          <div className="themed-scrollbar wrap-anywhere max-h-[50vh] overflow-y-auto whitespace-pre-wrap text-base leading-relaxed">
            {children}
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button>Close</Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </span>
  );
}
