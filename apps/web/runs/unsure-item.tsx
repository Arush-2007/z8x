"use client";

import type { UnsureAnswer } from "@z8x/adapters/postgres";
import { toast } from "../components/toast";
import { Button } from "../components/ui/button";
import { useChange } from "../lib/use-change";
import { answerUnsureAction } from "./actions";
import { SentItemData } from "./data-view";
import type { SentItem } from "./step-data";

const ANSWERS: [UnsureAnswer, string][] = [
  ["arrived", "It arrived"],
  ["send-again", "Send again"],
  ["go-on-without", "It did not arrive, go on without it"],
];

/** Something that may have been sent. The run waits until a person knows. */
export function UnsureItem({
  runId,
  stepId,
  item,
}: {
  runId: string;
  stepId: string;
  item: SentItem;
}) {
  const { isPending, run } = useChange();
  const name = `Item ${item.itemIndex + 1}`;
  return (
    <fieldset
      className="min-w-0 space-y-2 rounded-md border border-amber-600/40 p-3"
      disabled={isPending}
    >
      <legend className="sr-only">{name}</legend>
      <p className="text-sm font-medium">
        {name}: did it arrive? Look in the app it was sent to.
      </p>
      <p className="break-words font-mono text-xs text-muted-foreground">
        {item.error}
      </p>
      <SentItemData item={item} />
      <div className="flex flex-wrap gap-2 pt-1">
        {ANSWERS.map(([answer, label]) => (
          <Button
            key={answer}
            variant="outline"
            size="sm"
            onClick={() =>
              run(
                () => answerUnsureAction(runId, stepId, item.itemIndex, answer),
                ({ goesOn }) =>
                  toast.success(goesOn ? "The run goes on" : "Answer saved"),
              )
            }
          >
            {label}
          </Button>
        ))}
      </div>
    </fieldset>
  );
}
