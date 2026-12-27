"use client";

import {
  ChevronDownIcon,
  ChevronUpIcon,
  CircleAlertIcon,
  GripVerticalIcon,
  PencilIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LongText } from "../../../components/long-text";
import { Badge } from "../../../components/ui/badge";
import { cn } from "../../../lib/utils";
import type { FieldProps } from "../fields/field-props";
import { type Form, type ListItem, newItem, placeIn } from "../form";
import { usePanel } from "../panel-context";
import { renamesIn, withNewNames } from "../sheet/follow-columns";
import { useSheet } from "../sheet/sheet-context";
import { ItemPage } from "./item-page";
import { AddButton, EmptyList, ListHeader } from "./list-header";
import { capitalized } from "./summary";
import { moved, useDrag } from "./use-drag";

/** What the list shows of one item. */
export interface ItemLine {
  title: string;
  /** In small letters below the title. */
  summary?: ReactNode;
  /** In place of the summary, and in red. Without it, what saving found. */
  problem?: string;
  picture: ReactNode;
  /** What the picture shows, for people who do not see it. */
  pictureInWords?: string;
}

/** What is open, and what it was before, for somebody who cancels. */
interface Opened {
  key: string;
  /** Null for a new one. */
  before: Form | null;
  seen: ReturnType<typeof useSheet>["seen"];
}

/**
 * A list whose items have a page each. What is typed there is in the form of the
 * step at once, so the panel knows that something is not saved.
 */
export function ItemPages({
  field: {
    setting: { schema, field },
    value,
    onChange,
    place,
    control,
  },
  itemName,
  lines,
  empty,
  canAdd = true,
  note,
  folded,
  footer,
  deleteNote,
  page: pageOf,
  className,
}: {
  field: FieldProps<ListItem[]>;
  /** Such as “rule”, for “Rule 1 of 3” and “Add rule”. */
  itemName: string;
  /** One for each item. */
  lines: ItemLine[];
  empty: { title: string; text: string; picture: ReactNode };
  canAdd?: boolean;
  /** Below the title, while there are items. */
  note?: string;
  /** With it, a list that has items starts folded, and shows this in its title. */
  folded?: ReactNode;
  /** Beside the button that saves the step, unless an item is wrong. */
  footer?: ReactNode;
  /** What deleting one means for what is left. */
  deleteNote: string;
  page: (opened: {
    form: Form;
    line: ItemLine;
    /** Such as `rules.0`. */
    place: string;
    onChange: (form: Form) => void;
  }) => ReactNode;
  className?: string;
}) {
  const { page, problems } = usePanel();
  const { seen } = useSheet();
  const [opened, setOpened] = useState<Opened | null>(null);
  /** For people who do not see that an item has moved. */
  const [said, setSaid] = useState("");
  const addButton = useRef<HTMLButtonElement>(null);

  const items = schema.items ?? {};
  const listName = schema.title ?? "";
  const index = value.findIndex(({ key }) => key === opened?.key);
  const item = value[index];
  const line = lines[index];
  const isPage = opened !== null && item !== undefined && line !== undefined;

  const { setIsOpen } = page;
  useEffect(() => {
    setIsOpen(isPage);
    // The account may hide all settings, and the page with them.
    return () => setIsOpen(false);
  }, [isPage, setIsOpen]);

  const problemOf = (index: number) => {
    const own = lines[index]?.problem;
    if (own) return own;
    const at = placeIn(place, index);
    for (const [setting, messages] of problems) {
      if (setting === at || setting?.startsWith(`${at}.`)) return messages[0];
    }
  };
  const wrong = lines.map((_, index) => problemOf(index));
  const hasProblems = wrong.some(Boolean);

  const canFold = folded !== undefined && value.length > 0;
  const [isUnfolded, setIsUnfolded] = useState(value.length === 0);
  // A message must never stay folded away.
  const isFolded = canFold && !isUnfolded && !hasProblems;

  const { listRef, drag, handle } = useDrag(move);
  function move(from: number, to: number) {
    const line = lines[from];
    if (!line || to < 0 || to >= value.length) return;
    onChange(moved(value, from, to));
    setSaid(`${line.title} is now ${itemName} ${to + 1} of ${value.length}`);
  }
  /** Keeps the focus on the item, so that it can be moved on. */
  const moveBy = (index: number, by: -1 | 1) => {
    const key = value[index]?.key;
    move(index, index + by);
    const isLast = index + by === (by === 1 ? value.length - 1 : 0);
    const button = `${key} ${(by === 1) !== isLast ? "down" : "up"}`;
    requestAnimationFrame(() =>
      listRef.current
        ?.querySelector<HTMLElement>(`[data-button="${button}"]`)
        ?.focus(),
    );
  };

  /** The item whose page was closed, until the focus is back in the list. */
  const closed = useRef<string | null>(null);
  useEffect(() => {
    if (page.isOpen || closed.current === null) return;
    const edit = listRef.current?.querySelector<HTMLElement>(
      `[data-button="${closed.current} edit"]`,
    );
    (edit ?? addButton.current)?.focus();
    closed.current = null;
  }, [page.isOpen, listRef]);

  const open = ({ key, form }: ListItem) => {
    setIsUnfolded(true);
    setOpened({ key, before: form, seen });
  };
  const add = () => {
    const item = newItem(schema, field);
    setIsUnfolded(true);
    onChange([...value, item]);
    setOpened({ key: item.key, before: null, seen });
  };
  const close = () => {
    // After a new one, people often add another.
    closed.current = opened?.before ? opened.key : "";
    setOpened(null);
  };
  const cancel = () => {
    const { key, before, seen: seenBefore } = opened ?? {};
    // The columns may have been read since, with new names.
    const renames = renamesIn(seenBefore ?? null, seen);
    onChange(
      value.flatMap((one) =>
        one.key !== key
          ? one
          : before
            ? { ...one, form: withNewNames(items, before, renames) }
            : [],
      ),
    );
    close();
  };
  const addAnother = (
    <AddButton
      ref={addButton}
      itemName={itemName}
      isOff={value.length === 0 && !canAdd}
      onClick={add}
    />
  );
  const itemPlace = placeIn(place, index);

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset has a look of its own
    <div
      role="group"
      {...control}
      aria-label={listName}
      className={cn("space-y-3", className)}
    >
      {canFold ? (
        <button
          type="button"
          aria-expanded={!isFolded}
          disabled={hasProblems}
          onClick={() => setIsUnfolded(isFolded)}
          className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-sm py-1 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default"
        >
          <span className="flex items-center gap-2 font-medium text-sm">
            {listName}
            <Badge variant="secondary">{value.length}</Badge>
          </span>
          <span className="flex items-center gap-2 text-muted-foreground">
            {folded}
            <ChevronDownIcon
              aria-hidden
              className={cn(
                "size-4 transition-transform",
                !isFolded && "rotate-180",
              )}
            />
          </span>
        </button>
      ) : (
        <ListHeader title={listName} count={value.length} note={note}>
          {value.length > 0 ? addAnother : null}
        </ListHeader>
      )}
      {canFold && !isFolded ? (
        <div className="flex items-center justify-between gap-3">
          <p className="text-muted-foreground text-xs">{note}</p>
          {addAnother}
        </div>
      ) : null}

      {value.length === 0 ? (
        <EmptyList {...empty}>{addAnother}</EmptyList>
      ) : isFolded ? null : (
        <ol ref={listRef} className="space-y-2">
          {value.map((item, index) => {
            const line = lines[index];
            if (!line) return null;
            const { title, summary, picture, pictureInWords } = line;
            const problem = wrong[index];
            const { key } = item;
            return (
              <li
                key={key}
                className={cn(
                  "relative flex items-center gap-2.5 rounded-lg border bg-background py-2 pr-1.5 pl-1 transition-colors hover:bg-accent/60 max-sm:gap-1.5 max-sm:pr-0.5",
                  problem &&
                    "border-destructive/60 bg-destructive/5 hover:bg-destructive/10",
                  drag?.from === index && "opacity-50",
                  // Where it lands: above this one, or below it on the way down.
                  drag &&
                    drag.from !== index &&
                    drag.to === index &&
                    (drag.to < drag.from
                      ? "before:-top-1.5 before:absolute before:inset-x-0 before:h-0.5 before:rounded before:bg-primary"
                      : "after:-bottom-1.5 after:absolute after:inset-x-0 after:h-0.5 after:rounded after:bg-primary"),
                )}
              >
                {/* The two arrows do the same without a mouse. */}
                <span
                  aria-hidden
                  data-handle
                  {...handle(index)}
                  className="relative z-10 flex h-9 w-6 shrink-0 cursor-grab touch-none items-center justify-center text-muted-foreground active:cursor-grabbing"
                >
                  <GripVerticalIcon className="size-4" />
                </span>
                <span className="w-4 shrink-0 text-center text-muted-foreground text-xs">
                  {index + 1}
                </span>
                {picture}
                <div className="min-w-0 flex-1">
                  <LongText
                    label={capitalized(itemName)}
                    className="font-medium text-sm"
                  >
                    {title}
                  </LongText>
                  {problem ? (
                    <p
                      data-slot="form-message"
                      className="wrap-anywhere text-destructive text-xs"
                    >
                      {problem}
                    </p>
                  ) : summary ? (
                    <div className="wrap-anywhere text-muted-foreground text-xs">
                      {summary}
                    </div>
                  ) : null}
                  {pictureInWords ? (
                    <span className="sr-only">{pictureInWords}</span>
                  ) : null}
                </div>
                <div className="relative z-10 flex shrink-0 flex-col">
                  <MoveButton
                    label={`Move ${title} up`}
                    button={`${key} up`}
                    isOff={index === 0}
                    onClick={() => moveBy(index, -1)}
                  >
                    <ChevronUpIcon className="size-3.5" />
                  </MoveButton>
                  <MoveButton
                    label={`Move ${title} down`}
                    button={`${key} down`}
                    isOff={index === value.length - 1}
                    onClick={() => moveBy(index, 1)}
                  >
                    <ChevronDownIcon className="size-3.5" />
                  </MoveButton>
                </div>
                {/* A click anywhere on the line opens the page. */}
                <button
                  type="button"
                  aria-label={`Edit ${title}`}
                  data-button={`${key} edit`}
                  onClick={() => open(item)}
                  className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg outline-none before:absolute before:inset-0 before:rounded-lg focus-visible:before:ring-[3px] focus-visible:before:ring-ring/50"
                >
                  {problem ? (
                    <CircleAlertIcon className="size-4 text-destructive" />
                  ) : (
                    <PencilIcon className="size-4" />
                  )}
                </button>
              </li>
            );
          })}
        </ol>
      )}
      <p role="status" className="sr-only">
        {said}
      </p>

      {page.footer && value.length > 0
        ? createPortal(
            hasProblems ? (
              <p className="flex items-center gap-1.5 text-destructive text-sm">
                <CircleAlertIcon className="size-4 shrink-0" />
                Fix the marked {itemName}s before saving.
              </p>
            ) : (
              footer
            ),
            page.footer,
          )
        : null}

      {isPage && page.slot
        ? createPortal(
            <ItemPage
              key={item.key}
              listName={listName}
              itemName={itemName}
              heading={
                opened.before === null
                  ? `New ${itemName}`
                  : `${capitalized(itemName)} ${index + 1} of ${value.length}`
              }
              isNew={opened.before === null}
              title={line.title}
              deleteNote={deleteNote}
              form={item.form}
              onSave={async () => {
                const { isRight, failure } = await page.check(place, itemPlace);
                if (isRight) close();
                return failure ?? null;
              }}
              onCancel={cancel}
              onDelete={() => {
                onChange(value.filter((one) => one !== item));
                close();
              }}
            >
              {pageOf({
                form: item.form,
                line,
                place: itemPlace,
                onChange: (form) =>
                  onChange(
                    value.map((one) => (one === item ? { ...one, form } : one)),
                  ),
              })}
            </ItemPage>,
            page.slot,
          )
        : null}
    </div>
  );
}

const MoveButton = ({
  label,
  button,
  isOff,
  onClick,
  children,
}: {
  label: string;
  button: string;
  isOff: boolean;
  onClick: () => void;
  children: ReactNode;
}) => (
  <button
    type="button"
    aria-label={label}
    data-button={button}
    disabled={isOff}
    onClick={onClick}
    className="flex h-4.5 w-7 cursor-pointer items-center justify-center rounded text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 disabled:invisible"
  >
    {children}
  </button>
);
