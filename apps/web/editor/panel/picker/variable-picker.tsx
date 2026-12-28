"use client";

import { Braces, ChevronRight } from "lucide-react";
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { LongText } from "../../../components/long-text";
import { Button } from "../../../components/ui/button";
import { OverlayCloseAction } from "../../../components/ui/close-button";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from "../../../components/ui/popover";
import { cn } from "../../../lib/utils";
import { StepIcon } from "../../step-icon";
import { usePanel } from "../panel-context";
import {
  filterSources,
  type PickerField,
  type PickerSource,
  written,
} from "./picker-sources";

/**
 * Fixed, so that going from one list to the other never moves or resizes it.
 */
const HEIGHT = "h-[min(22rem,60vh)]";

/**
 * The “insert a field” picker, in two lists: the earlier steps, and over it the
 * fields of the one that was opened.
 *
 * It opens beside the whole panel, in the same place for every field. The person
 * stays in the field and goes on typing. After `@<`, what they type narrows the
 * lists, and the arrow keys and Enter belong to the picker.
 */
export function VariablePicker({
  isOpen: wantsToOpen,
  onOpenChange,
  onPick,
  query,
  fieldRef,
  buttonClassName,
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
  /**
   * Shows a button that opens it, for the keypad of a formula. It then closes
   * after each pick. Without a button it stays, so that several can be picked.
   */
  buttonClassName?: string;
}) {
  const { sources: allSources, sourcesProblem, takesReferences } = usePanel();
  const isOpen = wantsToOpen && takesReferences;
  const hasButton = buttonClassName !== undefined;
  const openedByButton = useRef(false);
  // A pick puts the caret behind what it wrote. The button must not take it back.
  const hasPicked = useRef(false);
  const [openedKey, setOpenedKey] = useState<string | null>(null);

  const sources = query ? filterSources(allSources, query) : allSources;
  // Once only one step can still be meant, its fields show without a click.
  const onlyKey =
    query && sources.length === 1 ? (sources[0]?.key ?? null) : null;
  const opened =
    sources.find(({ key }) => key === openedKey) ??
    sources.find(({ key }) => key === onlyKey) ??
    null;
  const wasOpenedByHand = opened !== null && opened.key === openedKey;

  const close = () => {
    onOpenChange(false);
    openedByButton.current = false;
    setOpenedKey(null);
  };
  const goBack = wasOpenedByHand ? () => setOpenedKey(null) : close;
  const pick = ({ path, blocked }: PickerField) => {
    if (blocked) return;
    hasPicked.current = true;
    onPick(path);
    if (hasButton) close();
  };

  const listKey = `${query ?? ""} ${opened?.key ?? ""}`;
  const count = opened ? opened.fields.length : sources.length;
  const [active, setActive] = useActiveRow(listKey, count);
  useKeys(isOpen && query !== null, fieldRef, {
    move: (by) => count > 0 && setActive((active + by + count) % count),
    accept: () => {
      if (!opened) return setOpenedKey(sources[active]?.key ?? null);
      const field = opened.fields[active];
      if (field) pick(field);
    },
  });

  return (
    <Popover
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) return close();
        openedByButton.current = true;
        hasPicked.current = false;
        onOpenChange(true);
      }}
    >
      {hasButton ? (
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            className={buttonClassName}
            aria-label="Insert a field from upstream nodes"
          >
            <Braces className="size-4" />
          </Button>
        </PopoverTrigger>
      ) : null}
      <PopoverAnchor virtualRef={besideDialogOf(fieldRef)} />
      <PopoverContent
        side="right"
        align="center"
        sideOffset={16}
        collisionPadding={16}
        className="w-80 overflow-hidden border-primary/60 p-0"
        aria-label="Insert a field"
        onOpenAutoFocus={(event) => {
          if (!openedByButton.current) event.preventDefault();
        }}
        onCloseAutoFocus={(event) => {
          if (!hasButton || hasPicked.current) event.preventDefault();
        }}
        onInteractOutside={(event) => {
          const { target } = event.detail.originalEvent;
          if (target instanceof Node && fieldRef.current?.contains(target)) {
            event.preventDefault();
          }
        }}
        onEscapeKeyDown={(event) => {
          if (!wasOpenedByHand) return;
          event.preventDefault();
          setOpenedKey(null);
        }}
      >
        {sources.length === 0 ? (
          <>
            <Header title="Insert a field" onClose={close} />
            <div className="px-3 py-6 text-center text-sm text-muted-foreground">
              {query ? (
                <>
                  Nothing starts with{" "}
                  <span className="break-all font-mono text-foreground">
                    {query}
                  </span>
                  .
                </>
              ) : (
                "No previous steps are connected before this one yet."
              )}
            </div>
          </>
        ) : (
          <div className={cn("relative flex flex-col", HEIGHT)}>
            <Header title="Insert a field" onClose={close} />
            <Body>
              {sources.map((source, index) => (
                <SourceRow
                  key={source.key}
                  source={source}
                  isActive={!opened && query !== null && index === active}
                  onOpen={() => setOpenedKey(source.key)}
                />
              ))}
            </Body>
            {opened ? (
              <div className="absolute inset-0 flex flex-col bg-popover">
                <Header
                  title={opened.label}
                  onClose={goBack}
                  closeLabel={
                    wasOpenedByHand ? "Back to the list of nodes" : "Close"
                  }
                />
                <Body note={sourcesProblem ?? opened.note}>
                  {opened.fields.map((field, index) => (
                    <FieldRow
                      key={field.path}
                      field={field}
                      isActive={query !== null && index === active}
                      onPick={() => pick(field)}
                    />
                  ))}
                </Body>
              </div>
            ) : null}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** The dialog around the field, or the field itself outside of one. */
function besideDialogOf(fieldRef: RefObject<HTMLElement | null>) {
  return {
    get current() {
      const field = fieldRef.current;
      const dialog = field?.closest('[data-slot="dialog-content"]');
      return (dialog ?? field) as HTMLElement;
    },
  };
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

const Header = ({
  title,
  onClose,
  closeLabel,
}: {
  title: string;
  onClose: () => void;
  closeLabel?: string;
}) => (
  <div className="relative border-b px-8 py-2 text-center text-sm font-medium">
    <span className="break-words">{title}</span>
    <OverlayCloseAction
      className="top-1.5 right-1.5"
      onClick={onClose}
      aria-label={closeLabel}
    />
  </div>
);

const Body = ({
  note,
  children,
}: {
  note?: string | null;
  children: ReactNode;
}) => (
  <div
    className="themed-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain p-1"
    onWheel={(event) => {
      // The dialog below stops every wheel outside of itself.
      event.currentTarget.scrollTop += event.deltaY;
    }}
  >
    <ul>{children}</ul>
    {note ? (
      <p className="px-2 py-1.5 text-xs text-muted-foreground">{note}</p>
    ) : null}
  </div>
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
        "flex min-h-13 w-full items-center gap-2.5 rounded-md px-2 py-2 text-left hover:bg-muted",
        isActive && "bg-muted",
      )}
      onClick={onOpen}
    >
      <span className="flex size-4 shrink-0 items-center justify-center">
        <StepIcon node={source.node} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block break-words text-sm font-medium text-foreground">
          {source.label}
        </span>
        {source.sublabel ? (
          <span className="block break-words text-xs text-muted-foreground">
            {source.sublabel}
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
        isActive && "bg-muted",
        blocked && "opacity-60",
      )}
    >
      {/* Beside the texts, because the dots of the example are a button too. */}
      <button
        type="button"
        data-active={isActive || undefined}
        aria-disabled={blocked !== null}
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
              className="max-w-[55%] shrink-0 text-muted-foreground text-xs"
            >
              {example}
            </LongText>
          ) : null}
        </span>
        <span className="w-full break-all font-mono text-xs text-muted-foreground">
          {written(path)}
        </span>
        {blocked ? (
          <span className="text-xs text-muted-foreground">{blocked}</span>
        ) : null}
      </div>
    </li>
  );
};
