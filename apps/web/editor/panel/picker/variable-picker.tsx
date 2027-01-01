"use client";

import { Braces, ChevronRight, Plus, Search } from "lucide-react";
import {
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { LongText } from "../../../components/long-text";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import { cn } from "../../../lib/utils";
import { StepIcon } from "../../step-icon";
import { usePanel } from "../panel-context";
import { SidePanel } from "../side-panel";
import {
  filterSources,
  type PickerField,
  type PickerSource,
  written,
} from "./picker-sources";

/**
 * “Select field”, in two lists: the earlier steps, and the fields of the one that
 * was opened. It stands beside the panel, and closes after a pick.
 *
 * The button puts the person into its search. After `@<` they stay in the field
 * and go on typing, which narrows the lists, and the arrow keys and Enter belong
 * to the picker.
 */
export function VariablePicker({
  isOpen,
  onOpenChange,
  onPick,
  query,
  fieldRef,
  buttonClassName,
  buttonText,
  fieldButton = false,
}: {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  /** Gets the path, such as `HTTP_REQUEST_1.body`. */
  onPick: (path: string) => void;
  /**
   * What was typed since `@<`, or null outside of a reference. Empty is not the
   * same as null: the person has just typed `@<`, so the keys are the picker's.
   */
  query: string | null;
  /** The field it writes into. */
  fieldRef: RefObject<HTMLElement | null>;
  /** Shows a button that opens it, such as in the keypad of a formula. */
  buttonClassName?: string;
  /** What the button says, instead of showing only braces. */
  buttonText?: string;
  /** Shows the button “+ Field” at the end of a field. */
  fieldButton?: boolean;
}) {
  const { sources: allSources, sourcesProblem } = usePanel();
  const [search, setSearch] = useState("");
  const [openedKey, setOpenedKey] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const prefix = query ? filterSources(allSources, query) : allSources;
  const needle = search.toLowerCase().trim();
  const sources = needle
    ? prefix.flatMap((source) => {
        const fields = source.fields.filter((field) =>
          [source.node.name, field.path, field.label].some((text) =>
            text.toLowerCase().includes(needle),
          ),
        );
        return fields.length ? [{ ...source, fields }] : [];
      })
    : prefix;
  const opened =
    prefix.find((source) => source.key === openedKey) ??
    (query && sources.length === 1 ? sources[0] : undefined);
  const fields =
    sources.find((source) => source.key === opened?.key)?.fields ?? [];
  const count = opened ? fields.length : sources.length;
  const [active, setActive] = useActiveRow(
    JSON.stringify([query, search, opened?.key]),
    count,
  );
  /** @param focus where the person goes on: where they were, or nowhere new */
  const close = (focus: "button" | "field" | "none") => {
    setSearch("");
    setOpenedKey(null);
    onOpenChange(false);
    if (focus === "none") return;
    // Only then, because Options is hidden for as long as this shows.
    requestAnimationFrame(() =>
      (focus === "button" && query === null && button.current
        ? button.current
        : fieldRef.current?.querySelector<HTMLElement>(
            "[role=textbox],input,textarea",
          )
      )?.focus({ preventScroll: true }),
    );
  };
  const pick = (field?: PickerField) => {
    if (!field || field.blocked) return;
    onPick(field.path);
    close("field");
  };
  const show = (key: string | null) => {
    setOpenedKey(key);
    if (query === null) searchRef.current?.focus();
  };
  const move = (by: number) => {
    if (count) setActive((active + by + count) % count);
  };
  const accept = () => {
    if (opened) pick(fields[active]);
    else show(sources[active]?.key ?? null);
  };
  useKeys(isOpen && query !== null, fieldRef, { move, accept });
  useEffect(() => {
    if (!isOpen) return;
    const outside = (event: Event) => {
      const target = event.target;
      if (
        !(target instanceof Element) ||
        fieldRef.current?.contains(target) ||
        list.current?.closest(".step-side")?.contains(target)
      )
        return;
      // The full example opens its own dialog.
      if (
        target.closest('[data-slot="dialog-content"]') ===
        fieldRef.current?.closest('[data-slot="dialog-content"]')
      )
        close("none");
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
    };
  });
  const typing = query !== null || (!fieldButton && !buttonClassName);
  return (
    <>
      {fieldButton || buttonClassName ? (
        <Button
          type="button"
          variant={fieldButton ? "ghost" : buttonText ? "link" : "outline"}
          ref={button}
          className={fieldButton ? "field-button" : buttonClassName}
          aria-label={
            fieldButton
              ? "Select field"
              : (buttonText ?? "Insert a field from upstream nodes")
          }
          aria-pressed={isOpen}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => (isOpen ? close("button") : onOpenChange(true))}
        >
          {fieldButton ? (
            <>
              <Plus />
              <span>Field</span>
            </>
          ) : (
            <>
              <Braces />
              {buttonText}
            </>
          )}
        </Button>
      ) : null}
      {isOpen ? (
        <SidePanel
          picker
          typing={typing}
          title={opened?.node.name ?? "Select field"}
          onBack={openedKey ? () => show(null) : undefined}
          onClose={() => close("button")}
        >
          <div ref={list} className="flex min-h-0 flex-col gap-4 p-5">
            <div className="relative">
              <Search className="absolute top-3 left-3 size-4 text-muted-foreground" />
              <Input
                ref={searchRef}
                aria-label="Search fields"
                placeholder="Search fields"
                className="pl-9"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing) return;
                  if (event.key === "ArrowDown") move(1);
                  else if (event.key === "ArrowUp") move(-1);
                  else if (event.key === "Enter") accept();
                  else return;
                  event.preventDefault();
                }}
              />
            </div>
            <div className="themed-scrollbar min-h-0 space-y-2 overflow-y-auto overscroll-contain">
              <p className="wrap-anywhere font-semibold text-sm">
                {opened?.label ?? "Previous steps"}
              </p>
              <ul className="space-y-2">
                {opened
                  ? fields.map((field, index) => (
                      <FieldRow
                        key={field.path}
                        field={field}
                        isActive={index === active}
                        onPick={() => pick(field)}
                      />
                    ))
                  : sources.map((source, index) => (
                      <SourceRow
                        key={source.key}
                        source={source}
                        isActive={index === active}
                        onOpen={() => show(source.key)}
                      />
                    ))}
              </ul>
              {!count ? (
                <p className="text-muted-foreground text-sm">
                  {query || search
                    ? "No matching fields."
                    : "No previous steps are connected before this one yet."}
                </p>
              ) : null}
              {sourcesProblem || opened?.note ? (
                <p className="text-muted-foreground text-xs">
                  {sourcesProblem ?? opened?.note}
                </p>
              ) : null}
            </div>
          </div>
        </SidePanel>
      ) : null}
    </>
  );
}

/** Which row Enter takes. A different list starts again at its first row. */
function useActiveRow(listKey: string, count: number) {
  const [row, setRow] = useState({ listKey, index: 0 });
  const index = row.listKey === listKey ? row.index : 0;
  return [
    Math.min(index, Math.max(count - 1, 0)),
    (next: number) => setRow({ listKey, index: next }),
  ] as const;
}

/**
 * Takes the arrow keys and Enter while a reference is being typed. The keys go to
 * the field, which has the focus, so they are caught before the form gets them.
 */
function useKeys(
  isListening: boolean,
  fieldRef: RefObject<HTMLElement | null>,
  keys: { move: (by: 1 | -1) => void; accept: () => void },
) {
  const latest = useRef(keys);
  useEffect(() => {
    latest.current = keys;
  });
  useEffect(() => {
    if (!isListening) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      const { target, key } = event;
      if (!(target instanceof Node && fieldRef.current?.contains(target))) {
        return;
      }
      if (key === "ArrowDown") latest.current.move(1);
      else if (key === "ArrowUp") latest.current.move(-1);
      // Also with nothing to take. Half a reference must never save the panel.
      else if (key === "Enter") latest.current.accept();
      else return;
      event.preventDefault();
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [isListening, fieldRef]);
}

/** Keeps the active row in view when the arrow keys move past the edge. */
const useScrollIntoView = (isActive: boolean) =>
  useCallback(
    (row: HTMLElement | null) => {
      if (isActive) row?.scrollIntoView({ block: "nearest" });
    },
    [isActive],
  );

const SourceRow = ({
  source,
  isActive,
  onOpen,
}: {
  source: PickerSource;
  isActive: boolean;
  onOpen: () => void;
}) => (
  <li>
    <button
      type="button"
      ref={useScrollIntoView(isActive)}
      data-active={isActive || undefined}
      className={cn(
        "flex min-h-16 w-full items-center gap-3 rounded-lg border px-3 py-2 text-left hover:bg-muted",
        isActive && "bg-primary/10 text-primary",
      )}
      onClick={onOpen}
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <StepIcon node={source.node} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block break-words text-sm font-medium text-foreground">
          {source.node.name}
        </span>
        {source.sublabel ? (
          <span className="block break-words text-xs text-muted-foreground step-source">
            {source.label}
          </span>
        ) : null}
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
    </button>
  </li>
);

const FieldRow = ({
  field: { label, path, example, blocked },
  isActive,
  onPick,
}: {
  field: PickerField;
  isActive: boolean;
  onPick: () => void;
}) => {
  const id = useId();
  return (
    <li
      ref={useScrollIntoView(isActive)}
      className={cn(
        "relative rounded-md px-2 py-1.5 text-sm hover:bg-muted",
        isActive && "bg-primary/10 text-primary",
        blocked && "opacity-60",
      )}
    >
      {/* Beside the texts, because the dots of the example are a button too. */}
      <button
        type="button"
        data-active={isActive || undefined}
        aria-disabled={blocked !== null}
        title={written(path)}
        aria-labelledby={id}
        className={cn(
          "absolute inset-0 rounded-md",
          blocked && "cursor-not-allowed",
        )}
        onClick={onPick}
      />
      <div id={id} className="flex flex-col items-start gap-0.5">
        <span className="flex w-full items-baseline justify-between gap-3">
          <span className="min-w-0 break-words font-medium text-foreground">
            {label}
          </span>
          {example ? (
            <LongText
              label="Example"
              className="ml-auto max-w-[55%] shrink-0 text-muted-foreground text-xs"
            >
              {example}
            </LongText>
          ) : null}
          <Plus
            aria-hidden
            className="size-4 shrink-0 self-center text-primary"
          />
        </span>

        {blocked ? (
          <span className="text-xs text-muted-foreground">{blocked}</span>
        ) : null}
      </div>
    </li>
  );
};
