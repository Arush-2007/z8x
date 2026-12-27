"use client";

import {
  ChevronDownIcon,
  ChevronUpIcon,
  CircleAlertIcon,
  EyeIcon,
  GripVerticalIcon,
  PencilIcon,
  PlusIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LongText } from "../../../components/long-text";
import { Badge } from "../../../components/ui/badge";
import { Button } from "../../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../../../components/ui/dialog";
import { cn } from "../../../lib/utils";
import type { FieldProps } from "../fields/field-props";
import { type Form, type ListItem, newItem, placeIn, saveForm } from "../form";
import { usePanel, WithoutReferences } from "../panel-context";
import { renamesIn, withNewNames } from "../sheet/follow-columns";
import { useSheet } from "../sheet/sheet-context";
import { Look, SheetPreview } from "./previews";
import { RulePage } from "./rule-page";
import {
  lookInWords,
  missingColumn,
  moved,
  ruleIn,
  ruleInWords,
} from "./rule-text";
import { useDrag } from "./use-drag";

/** What is open, and what it was before, for somebody who cancels. */
interface Opened {
  key: string;
  /** Null for a new rule. */
  before: Form | null;
  seen: ReturnType<typeof useSheet>["seen"];
}

/**
 * The rules that colour a tab, in the order in which Google asks them. Each one
 * opens a page of its own. What is typed there is in the form of the step at
 * once, so the panel knows that something is not saved.
 */
export function ColourRulesField({
  setting: { schema, field },
  value,
  onChange,
  place,
  control,
}: FieldProps<ListItem[]>) {
  const { page, problems } = usePanel();
  const { seen } = useSheet();
  const [opened, setOpened] = useState<Opened | null>(null);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  /** For people who do not see that a rule has moved. */
  const [said, setSaid] = useState("");
  const addButton = useRef<HTMLButtonElement>(null);

  const items = schema.items ?? {};
  const columns = seen?.columns ?? [];
  const index = value.findIndex(({ key }) => key === opened?.key);
  const item = value[index];
  const isPage = opened !== null && item !== undefined;

  const { setIsOpen } = page;
  useEffect(() => {
    setIsOpen(isPage);
    // The account may hide all settings, and the page with them.
    return () => setIsOpen(false);
  }, [isPage, setIsOpen]);

  const rules = value.map(({ key, form }, index) => {
    const rule = ruleIn(saveForm(items, form, () => undefined));
    const words = ruleInWords(rule, schema);
    return {
      key,
      rule,
      words,
      title: rule.name || words || `Rule ${index + 1}`,
      problem: problemOf(index, missingColumn(rule, columns)),
    };
  });
  function problemOf(index: number, missing: string | undefined) {
    if (missing !== undefined) {
      return `“${missing}” is no longer in this tab. Choose another column.`;
    }
    const at = placeIn(place, index);
    for (const [setting, messages] of problems) {
      if (setting === at || setting?.startsWith(`${at}.`)) return messages[0];
    }
  }

  const { listRef, drag, handle } = useDrag(move);
  function move(from: number, to: number) {
    const rule = rules[from];
    if (!rule || to < 0 || to >= value.length) return;
    onChange(moved(value, from, to));
    setSaid(`${rule.title} is now rule ${to + 1} of ${value.length}`);
  }
  /** Keeps the focus on the rule, so that it can be moved on. */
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

  /** The rule whose page was closed, until the focus is back in the list. */
  const closed = useRef<string | null>(null);
  useEffect(() => {
    if (page.isOpen || closed.current === null) return;
    const edit = listRef.current?.querySelector<HTMLElement>(
      `[data-button="${closed.current} edit"]`,
    );
    (edit ?? addButton.current)?.focus();
    closed.current = null;
  }, [page.isOpen, listRef]);

  const open = ({ key, form }: ListItem) =>
    setOpened({ key, before: form, seen });
  const add = () => {
    const item = newItem(schema, field);
    onChange([...value, item]);
    setOpened({ key: item.key, before: null, seen });
  };
  const close = () => {
    // After a new rule, people often add another one.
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

  const canAdd = columns.length > 0;
  const hasProblems = rules.some(({ problem }) => problem);
  const rulePlace = placeIn(place, index);

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset has a look of its own
    <div
      role="group"
      {...control}
      aria-label={schema.title}
      // Below a chosen tab there is a line already.
      className={cn("space-y-3", !seen?.tab && "border-t pt-5")}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="space-y-1">
          <p className="flex items-center gap-2 font-medium text-sm">
            {schema.title}
            {value.length > 0 ? (
              <Badge variant="secondary">{value.length}</Badge>
            ) : null}
          </p>
          {value.length > 0 ? (
            <p className="text-muted-foreground text-xs">
              The first matching rule wins. Drag to reorder.
            </p>
          ) : null}
        </div>
        {value.length > 0 ? (
          <Button
            ref={addButton}
            type="button"
            variant="outline"
            size="sm"
            onClick={add}
          >
            <PlusIcon className="size-4" />
            Add rule
          </Button>
        ) : null}
      </div>

      {value.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-lg border px-6 py-7 text-center">
          <NoRules />
          <p className="font-medium">No rules yet</p>
          <p className="text-muted-foreground text-sm">
            {canAdd
              ? "Choose which rows to colour and how they should look. Without rules, the step takes its colours out of the tab."
              : "Choose an account, spreadsheet and tab to get started."}
          </p>
          <Button
            ref={addButton}
            type="button"
            variant="outline"
            className="mt-1"
            disabled={!canAdd}
            onClick={add}
          >
            <PlusIcon className="size-4" />
            Add rule
          </Button>
        </div>
      ) : (
        <ol ref={listRef} className="space-y-2">
          {rules.map(({ key, rule, words, title, problem }, index) => (
            <li
              key={key}
              className={cn(
                "relative flex items-center gap-2.5 rounded-lg border bg-background py-2 pr-1.5 pl-1",
                problem && "border-destructive/60 bg-destructive/5",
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
                className="flex h-9 w-6 shrink-0 cursor-grab touch-none items-center justify-center text-muted-foreground active:cursor-grabbing"
              >
                <GripVerticalIcon className="size-4" />
              </span>
              <span className="w-4 shrink-0 text-center text-muted-foreground text-xs">
                {index + 1}
              </span>
              <Look rule={rule} />
              <div className="min-w-0 flex-1">
                <LongText label="Rule" className="font-medium text-sm">
                  {title}
                </LongText>
                {problem ? (
                  <p
                    data-slot="form-message"
                    className="wrap-anywhere text-destructive text-xs"
                  >
                    {problem}
                  </p>
                ) : rule.name ? (
                  <LongText
                    label="Rows"
                    className="text-muted-foreground text-xs"
                  >
                    {words}
                  </LongText>
                ) : null}
                <span className="sr-only">{lookInWords(rule)}</span>
              </div>
              <div className="flex shrink-0 flex-col">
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
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Edit ${title}`}
                data-button={`${key} edit`}
                onClick={() => {
                  const item = value[index];
                  if (item) open(item);
                }}
              >
                {problem ? (
                  <CircleAlertIcon className="size-4 text-destructive" />
                ) : (
                  <PencilIcon className="size-4" />
                )}
              </Button>
            </li>
          ))}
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
                Fix the marked rules before saving.
              </p>
            ) : canAdd ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsPreviewOpen(true)}
              >
                <EyeIcon className="size-4" />
                Preview rules
              </Button>
            ) : null,
            page.footer,
          )
        : null}
      <Dialog open={isPreviewOpen} onOpenChange={setIsPreviewOpen}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Preview of the rules</DialogTitle>
            <DialogDescription className="wrap-anywhere">
              {seen?.spreadsheet} / {seen?.tab}
            </DialogDescription>
          </DialogHeader>
          <p className="text-muted-foreground text-sm">
            One sample row for each rule, not the rows of your sheet. If several
            rules match a row, the first one sets its style.
          </p>
          <SheetPreview rules={rules} columns={columns} />
          <div className="mt-2 flex justify-end">
            <Button type="button" onClick={() => setIsPreviewOpen(false)}>
              Back to rules
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {isPage && page.slot
        ? createPortal(
            <WithoutReferences>
              <RulePage
                key={item.key}
                heading={
                  opened.before === null
                    ? "New rule"
                    : `Rule ${index + 1} of ${value.length}`
                }
                isNew={opened.before === null}
                schema={items}
                form={item.form}
                rule={rules[index]?.rule ?? ruleIn(null)}
                title={rules[index]?.title ?? ""}
                columns={columns}
                place={rulePlace}
                onChange={(form) =>
                  onChange(
                    value.map((one) => (one === item ? { ...one, form } : one)),
                  )
                }
                onSave={async () => {
                  const { isRight, failure } = await page.check(
                    place,
                    rulePlace,
                  );
                  if (isRight) close();
                  return failure ?? null;
                }}
                onCancel={cancel}
                onDelete={() => {
                  onChange(value.filter((one) => one !== item));
                  close();
                }}
              />
            </WithoutReferences>,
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
  children: React.ReactNode;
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

/** Three rows in three colours. */
const NoRules = () => (
  <div
    aria-hidden
    className="mb-1 grid w-18 gap-0.5 rounded-md border bg-white p-1.5"
  >
    {["#B8E3CE", "#FDEAB2", "#F4C7C3"].map((colour) => (
      <div
        key={colour}
        style={{ backgroundColor: colour }}
        className="flex h-3.5 items-center justify-around rounded-xs"
      >
        {[1, 2, 3].map((cell) => (
          <span key={cell} className="h-0.5 w-3 rounded bg-black/35" />
        ))}
      </div>
    ))}
  </div>
);
