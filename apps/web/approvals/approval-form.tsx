"use client";

import type { Question } from "@z8x/core/engine";
import { CheckIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "../components/toast";
import { Button } from "../components/ui/button";
import { Label } from "../components/ui/label";
import { Textarea } from "../components/ui/textarea";
import { useChange } from "../lib/use-change";
import { answerApprovalAction } from "./actions";

/** Nothing is approved before somebody presses the button. */
export function ApprovalForm({
  approvalId,
  asked,
}: {
  approvalId: string;
  asked: Question["texts"];
}) {
  const [texts, setTexts] = useState(() => asked.map(({ text }) => text));
  const { isPending, run } = useChange();
  const isEmpty = texts.some((text) => text.trim() === "");
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        run(
          () => answerApprovalAction(approvalId, texts),
          () => toast.success("Approved"),
        );
      }}
    >
      {texts.map((text, index) => {
        const id = `text-${index}`;
        return (
          // The list never changes, only the texts in it.
          <div key={id} className="space-y-2">
            <Label htmlFor={id} className="min-w-0 break-words leading-normal">
              {asked[index]?.title ?? nameOf(index, texts.length)}
            </Label>
            <Textarea
              id={id}
              value={text}
              disabled={isPending}
              className="max-h-[60vh]"
              onChange={({ target }) =>
                setTexts(texts.with(index, target.value))
              }
            />
          </div>
        );
      })}
      {isEmpty && (
        <p role="alert" className="text-destructive text-sm">
          A text cannot be empty. Reject it if it should not be used.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={isPending || isEmpty}>
          <CheckIcon className="size-4" />
          Approve
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={isPending}
          onClick={() =>
            run(
              () => answerApprovalAction(approvalId, null),
              () => toast.success("Rejected"),
            )
          }
        >
          <XIcon className="size-4" />
          Reject
        </Button>
      </div>
    </form>
  );
}

const nameOf = (index: number, count: number) =>
  count === 1 ? "Text" : `Text ${index + 1} of ${count}`;
