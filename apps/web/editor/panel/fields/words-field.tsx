"use client";

import { Check, Plus, X } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "../../../components/ui/button";
import { cn } from "../../../lib/utils";
import { ProblemLine } from "../message";
import { VariableInput } from "../picker/variable-input";
import type { FieldProps } from "./field-props";
import {
  hasWord,
  isUnfinished,
  withWords,
  wordsAsText,
  wordsIn,
} from "./words";

/** With more options than `most`, only the first `few` are shown. */
const SHOWN = { most: 7, few: 5 };

/** Several options, one by one. They are saved as one text with commas. */
export function WordsField({
  setting,
  value,
  onChange,
  control,
}: FieldProps<string>) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [typed, setTyped] = useState("");
  /** The option that is being changed, what it was, and what is saved of it now. */
  const [editing, setEditing] = useState<{
    at: number;
    was: string;
    saved: string;
  } | null>(null);
  const [isRepeated, setIsRepeated] = useState(false);
  const [showsAll, setShowsAll] = useState(false);

  const all = wordsIn(value);
  const last = typed.trim();
  // Not any more after something else has changed the text.
  const edited = editing && all[editing.at] === editing.saved ? editing : null;
  // What somebody still types is saved as well, so it is the last of them.
  const isAdding = !edited && last !== "" && all.at(-1) === last;
  const words = isAdding ? all.slice(0, -1) : all;
  const draft = edited || isAdding || last === "" ? typed : "";

  const save = (words: string[], draft = "") => {
    setTyped(draft);
    setIsRepeated(false);
    onChange(wordsAsText([...words, draft.trim()]));
  };
  /** Puts other words in the place of the one that is being changed. */
  const replace = ({ at }: { at: number }, by: string[]) =>
    words.flatMap((word, index) => (index === at ? by : [word]));

  const type = (text: string) => {
    const parts = wordsIn(text);
    // A comma ends a word. Somebody may also paste several.
    const isEnded = /,\s*$/.test(text) && wordsIn(`${text}x`).at(-1) === "x";
    if (edited) {
      setIsRepeated(false);
      setTyped(text);
      // It is saved once it has its end, or it would take in the options after it.
      if (isUnfinished(text)) return;
      if (parts.length < 2 && !isEnded) {
        const saved = parts[0] ?? edited.was;
        setEditing({ ...edited, saved });
        return onChange(wordsAsText(replace(edited, [saved])));
      }
      setEditing(null);
      return save(withWords([], replace(edited, parts)));
    }
    if (parts.length < 2 && !isEnded) return save(words, text);
    const rest = isEnded ? "" : (parts.pop() ?? "");
    setShowsAll(true);
    save(withWords(words, parts), rest);
  };

  /** With the button or Enter. */
  const finish = () => {
    const parts = wordsIn(draft);
    const others = edited ? replace(edited, []) : words;
    const [only = ""] = parts;
    if (parts.length === 0 || isUnfinished(draft)) return;
    if (parts.length === 1 && hasWord(others, only)) return setIsRepeated(true);
    setEditing(null);
    setShowsAll(true);
    if (edited) save(words);
    else save(withWords(words, parts));
  };
  const edit = (at: number) => {
    const was = words[at] ?? "";
    // Something typed before stays, because it is one of them already.
    setEditing({ at, was, saved: was });
    setTyped(was);
    setIsRepeated(false);
    boxRef.current?.querySelector("input")?.focus();
  };
  const remove = (at: number) => {
    setEditing(null);
    save(
      words.filter((_, index) => index !== at),
      edited ? "" : draft,
    );
  };

  const isCut = !showsAll && words.length > SHOWN.most;
  const shown = isCut ? words.slice(0, SHOWN.few) : words;
  return (
    <>
      <div
        ref={boxRef}
        className="rounded-xl border border-input bg-background p-2.5 shadow-xs has-aria-invalid:border-destructive"
      >
        {words.length > 0 ? (
          <ul className="mb-2.5 flex max-h-44 flex-wrap items-center gap-1.5 overflow-y-auto border-b p-0.5 pb-2.5">
            {shown.map((word, index) => (
              <li
                // biome-ignore lint/suspicious/noArrayIndexKey: a saved text may name one twice
                key={index}
                className={cn(
                  "flex items-start gap-1 rounded-md bg-primary/10 py-1.5 pr-1.5 pl-2 font-medium text-primary text-xs leading-5",
                  edited?.at === index && "ring-1 ring-primary",
                )}
              >
                <button
                  type="button"
                  title="Change it"
                  className="wrap-anywhere min-w-0 rounded-sm text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                  onClick={() => edit(index)}
                >
                  {word}
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${word}`}
                  className="flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground outline-none hover:bg-primary/15 focus-visible:ring-[3px] focus-visible:ring-ring/50"
                  onClick={() => remove(index)}
                >
                  <X className="size-3.5" />
                </button>
              </li>
            ))}
            {words.length > SHOWN.most ? (
              <li>
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className="h-7 px-1.5"
                  onClick={() => setShowsAll(isCut)}
                >
                  {isCut ? `+${words.length - SHOWN.few} more` : "Show fewer"}
                </Button>
              </li>
            ) : null}
          </ul>
        ) : null}
        <div className="flex items-center gap-2">
          <VariableInput
            {...control}
            aria-invalid={isRepeated || control["aria-invalid"]}
            placeholder={setting.field.placeholder}
            value={draft}
            onChange={type}
            onKeyDown={(event) => {
              // The picker took it, or an alphabet with a keyboard of its own.
              if (event.defaultPrevented || event.nativeEvent.isComposing) {
                return;
              }
              if (event.key === "Enter") {
                event.preventDefault();
                finish();
              }
              if (event.key === "Backspace" && draft === "" && !edited) {
                save(words.slice(0, -1));
              }
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={edited ? "Update the option" : "Add the option"}
            disabled={draft.trim() === ""}
            onClick={finish}
          >
            {edited ? <Check /> : <Plus />}
            {edited ? "Update" : "Add"}
          </Button>
        </div>
      </div>
      {isRepeated ? (
        <ProblemLine role="alert">
          This option is already in the list.
        </ProblemLine>
      ) : null}
      <p className="text-[13px] text-muted-foreground">
        Press Enter or choose Add after each option. One match is enough, and
        only whole words count.
      </p>
    </>
  );
}
