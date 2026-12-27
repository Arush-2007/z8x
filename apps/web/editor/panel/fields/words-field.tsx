"use client";

import { Plus, X } from "lucide-react";
import { useState } from "react";
import { Button } from "../../../components/ui/button";
import { VariableInput } from "../picker/variable-input";
import type { FieldProps } from "./field-props";
import { withWords, wordsAsText, wordsIn } from "./words";

/** Several words, one by one. They are saved as one text with commas. */
export function WordsField({
  setting,
  value,
  onChange,
  control,
}: FieldProps<string>) {
  const [typed, setTyped] = useState("");
  const all = wordsIn(value);
  // What somebody still types is saved as well, so it is the last of them.
  const last = typed.trim();
  const isTyping = last !== "" && all.at(-1) === last;
  const words = isTyping ? all.slice(0, -1) : all;
  const draft = isTyping || last === "" ? typed : "";

  const save = (words: string[], draft: string) => {
    setTyped(draft);
    onChange(wordsAsText([...words, draft.trim()]));
  };
  const type = (text: string) => {
    const parts = wordsIn(text);
    // A comma ends a word. Somebody may also paste several.
    const isEnded = /,\s*$/.test(text) && wordsIn(`${text}x`).at(-1) === "x";
    if (parts.length < 2 && !isEnded) return save(words, text);
    const rest = isEnded ? "" : (parts.pop() ?? "");
    save(withWords(words, parts), rest);
  };
  const add = () => save(withWords(words, wordsIn(draft)), "");

  return (
    <div className="space-y-2 rounded-xl border border-input bg-background p-1.5 shadow-xs has-aria-invalid:border-destructive">
      {words.length > 0 ? (
        <ul className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
          {words.map((word, index) => (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: a saved text may name one twice
              key={index}
              className="flex items-start gap-1 rounded-md bg-primary/10 py-1 pr-1 pl-2.5 text-[13px] text-primary leading-5"
            >
              <span className="wrap-anywhere min-w-0">{word}</span>
              <button
                type="button"
                aria-label={`Remove ${word}`}
                className="flex size-5 shrink-0 items-center justify-center rounded-sm outline-none hover:bg-primary/15 focus-visible:ring-[3px] focus-visible:ring-ring/50"
                onClick={() =>
                  save(
                    words.filter((_, other) => other !== index),
                    draft,
                  )
                }
              >
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex items-center gap-1">
        <VariableInput
          {...control}
          placeholder={
            words.length > 0 ? "Add another" : setting.field.placeholder
          }
          className="h-7 rounded-md border-transparent px-1.5 shadow-none hover:shadow-none"
          value={draft}
          onChange={type}
          onKeyDown={(event) => {
            // The picker took it, or an alphabet with a keyboard of its own.
            if (event.defaultPrevented || event.nativeEvent.isComposing) return;
            if (event.key === "Enter") {
              event.preventDefault();
              add();
            }
            if (event.key === "Backspace" && draft === "") {
              save(words.slice(0, -1), "");
            }
          }}
        />
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="size-7 shrink-0"
          aria-label="Add the word"
          disabled={draft.trim() === ""}
          onClick={add}
        >
          <Plus className="size-4" />
        </Button>
      </div>
    </div>
  );
}
