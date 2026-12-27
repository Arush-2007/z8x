"use client";

import { ChevronLeftIcon, Trash2Icon } from "lucide-react";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../../../components/ui/alert-dialog";
import { Button } from "../../../components/ui/button";
import { cn } from "../../../lib/utils";
import type { Form } from "../form";
import { usePanel } from "../panel-context";
import { PANEL_FOOTER } from "../panel-footer";

/** One item of a list, in the place of all settings of the step. */
export function ItemPage({
  listName,
  itemName,
  heading,
  isNew,
  title,
  deleteNote,
  form,
  onSave,
  onCancel,
  onDelete,
  children,
}: {
  /** On the button that goes back, such as “Values”. */
  listName: string;
  itemName: string;
  heading: string;
  isNew: boolean;
  title: string;
  deleteNote: string;
  form: Form;
  /** Goes back if the item is right. Else gives why it could not be checked. */
  onSave: () => Promise<string | null>;
  onCancel: () => void;
  onDelete: () => void;
  children: ReactNode;
}) {
  const pageRef = useRef<HTMLFormElement>(null);
  /** It was said about the form as it was then. */
  const [failure, setFailure] = useState<{ form: Form; text: string } | null>(
    null,
  );
  const [isDeleting, setIsDeleting] = useState(false);

  // What is not on the screen yet cannot take the focus.
  const { isOpen } = usePanel().page;
  useEffect(() => {
    if (isOpen)
      pageRef.current?.querySelector("input")?.focus({ preventScroll: true });
  }, [isOpen]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    // The form of the step is around this one in React, though not on the page.
    event.stopPropagation();
    if (event.target !== event.currentTarget) return;
    setFailure(null);
    const text = await onSave();
    setFailure(text === null ? null : { form, text });
    requestAnimationFrame(() =>
      pageRef.current
        ?.querySelector('[data-slot="form-message"]')
        ?.scrollIntoView({ block: "center" }),
    );
  };

  return (
    <form
      ref={pageRef}
      onSubmit={save}
      noValidate
      aria-label={heading}
      className="min-w-0 space-y-6"
    >
      <div className="grid grid-cols-[1fr_auto_1fr] items-center border-b pb-3">
        <Button
          type="button"
          variant="link"
          size="sm"
          className="justify-self-start px-0 has-[>svg]:px-0"
          onClick={onCancel}
        >
          <ChevronLeftIcon className="size-4" />
          {listName}
        </Button>
        <h3 className="font-medium text-sm">{heading}</h3>
      </div>

      {children}
      {failure?.form === form ? (
        <p role="alert" className="text-destructive text-sm">
          {failure.text}
        </p>
      ) : null}

      <div
        className={cn(
          PANEL_FOOTER,
          "flex flex-wrap items-center justify-end gap-2",
        )}
      >
        {isNew ? null : (
          <Button
            type="button"
            variant="ghost"
            className="mr-auto text-destructive hover:text-destructive max-sm:px-0"
            onClick={() => setIsDeleting(true)}
          >
            <Trash2Icon className="size-4" />
            {/* On a phone there is no room for all of it. */}
            <span>
              Delete<span className="max-sm:sr-only"> {itemName}</span>
            </span>
          </Button>
        )}
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit">
          {isNew ? "Add" : "Save"} {itemName}
        </Button>
      </div>

      <AlertDialog open={isDeleting} onOpenChange={setIsDeleting}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this {itemName}?</AlertDialogTitle>
            <AlertDialogDescription className="wrap-anywhere">
              “{title}” will be removed. {deleteNote}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep {itemName}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={onDelete}
            >
              Delete {itemName}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  );
}
