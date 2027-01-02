"use client";

import type { DescribedSchema } from "@z8x/core/node-format";
import {
  ChevronRight,
  CircleAlert,
  GripVertical,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import {
  type ComponentType,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Button } from "../../components/ui/button";
import { Label } from "../../components/ui/label";
import { cn } from "../../lib/utils";
import type { FieldProps } from "./fields/field-props";
import type { ProgramProps } from "./fields/program-fields";
import { followingNumbers } from "./following-numbers";
import {
  type Form,
  ITSELF,
  type ListItem,
  messagesIn,
  newItem,
  placeIn,
  type Setting,
  settingsOf,
  shownSettings,
} from "./form";
import { Help, HelpButton } from "./help";
import { Messages, problemIn } from "./message";
import { usePanel, useProblems } from "./panel-context";
import { PopUp } from "./pop-up";
import { missingIn } from "./sheet/missing-columns";
import { useSheet } from "./sheet/sheet-context";
import { SidePanel, useSide } from "./side-panel";
import { exampleOf, itemInWords } from "./summary";

/** `SettingsForm`, which shows the settings of each item and uses these lists. */
type Settings = ComponentType<{
  schema: DescribedSchema;
  form: Form;
  onChange: (form: Form, changed: string) => void;
  place: string;
  remove?: ReactNode;
}>;
type FieldOf = (
  kind: Setting["field"]["kind"],
) => ComponentType<FieldProps & Pick<ProgramProps, "values">>;

/** Repeats the fields of one item, such as a case of Switch. */
export function ListField({
  setting: { schema, field },
  value,
  onChange,
  place,
  control,
  Settings,
  fieldOf,
}: FieldProps<ListItem[]> & { Settings: Settings; fieldOf: FieldOf }) {
  const { open } = useSide();
  if (field.kind !== "list") return null;
  const { itemName, inLine, inCards, isOrdered } = field;
  const items = schema.items ?? {};
  const canRemove = value.length > Number(schema.minItems ?? 0);
  const remove = (item: ListItem) =>
    onChange(value.filter((other) => other !== item));
  const removeButton = (item: ListItem, index: number) =>
    canRemove ? (
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={() => remove(item)}
        aria-label={`Remove ${itemName} ${index + 1}`}
      >
        {inLine ? <X className="size-4" /> : <Trash2 className="size-4" />}
      </Button>
    ) : null;
  const change = (item: ListItem, form: Form) =>
    onChange(
      value.map((other) => (other === item ? { ...item, form } : other)),
    );
  const isGroups = items.properties !== undefined;
  const add = (
    <Button
      type="button"
      variant="link"
      className="add-button"
      onClick={() => {
        onChange([...value, newItem(schema, field)]);
        if (inCards) open(placeIn(place, value.length));
      }}
    >
      <Plus className="size-4" />
      Add {itemName}
    </Button>
  );

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset has a look of its own
    <div
      role="group"
      {...control}
      aria-label={schema.title}
      className={isGroups && !inLine && !inCards ? "space-y-6" : "space-y-2"}
    >
      {inCards ? (
        <>
          <div className="flex items-center justify-between gap-3">
            <Help id={`${control.id}-about`} text={schema.description}>
              <div className="setting-label">
                <h3 className="font-semibold">{schema.title}</h3>
                <HelpButton
                  name={schema.title ?? itemName}
                  text={schema.description}
                />
              </div>
            </Help>
            {add}
          </div>
          <ItemCards
            title={schema.title ?? ""}
            itemName={itemName}
            schema={items}
            value={value}
            onChange={onChange}
            place={place}
            isOrdered={isOrdered === true && value.length > 1}
            Settings={Settings}
          />
        </>
      ) : (
        value.map((item, index) => {
          const settings = (
            <Settings
              schema={items}
              form={item.form}
              onChange={(form) => change(item, form)}
              place={placeIn(place, index)}
            />
          );
          if (!isGroups) {
            return (
              <SingleItem
                key={item.key}
                schema={items}
                item={item}
                place={placeIn(place, index)}
                label={`${capitalized(itemName)} ${index + 1}`}
                onChange={(form) => change(item, form)}
                fieldOf={fieldOf}
              >
                {removeButton(item, index)}
              </SingleItem>
            );
          }
          if (inLine) {
            return (
              // biome-ignore lint/a11y/useSemanticElements: a fieldset has a look of its own
              <div
                key={item.key}
                role="group"
                aria-label={`${capitalized(itemName)} ${index + 1}`}
                className="space-y-2"
              >
                <div
                  className="item-line"
                  data-titles={inLine !== "without-titles"}
                >
                  {settings}
                  {removeButton(item, index)}
                </div>
                <Following settings={settingsOf(items)} form={item.form} />
              </div>
            );
          }
          return (
            <div
              key={item.key}
              className="space-y-4 border-t pt-4 first:border-0 first:pt-0"
            >
              <div className="flex items-center justify-between">
                <span className="font-medium text-sm">
                  {capitalized(itemName)} {index + 1}
                </span>
                {removeButton(item, index)}
              </div>
              {settings}
            </div>
          );
        })
      )}
      {inCards ? null : add}
    </div>
  );
}

/** What follows the first number of an item, if it has one. */
function Following({ settings, form }: { settings: Setting[]; form: Form }) {
  const first = settings.find(({ field }) => field.kind === "first-number");
  const text = String((first && form.values[first.name]) ?? "").trim();
  const next = followingNumbers(text);
  if (next.length === 0) return null;
  return (
    <p className="wrap-anywhere rounded-lg bg-muted px-3 py-2 text-muted-foreground text-sm">
      {[text, ...next].join(" › ")} …
    </p>
  );
}

/** Each item as one line with an example. A click opens its settings. */
function ItemCards({
  title,
  itemName,
  schema,
  value,
  onChange,
  place,
  isOrdered,
  Settings,
}: {
  title: string;
  itemName: string;
  schema: DescribedSchema;
  value: ListItem[];
  onChange: (value: ListItem[]) => void;
  place: string;
  isOrdered: boolean;
  Settings: Settings;
}) {
  const { sources, problems } = usePanel();
  const { opened, open } = useSide();
  const sheet = useSheet();
  const lines = useRef<HTMLUListElement>(null);
  /** The item that is being dragged. */
  const [dragged, setDragged] = useState<string | null>(null);

  const change = (next: ListItem[]) => {
    onChange(next);
    // The card stays with its item, which may have another place now.
    const shown = value.find((_, index) => opened === placeIn(place, index));
    if (!shown) return;
    const now = next.findIndex(({ key }) => key === shown.key);
    open(now === -1 ? null : placeIn(place, now));
  };
  const move = (from: number, to: number) => {
    const item = value[from];
    if (!item || from === to || to < 0 || to >= value.length) return;
    change(value.toSpliced(from, 1).toSpliced(to, 0, item));
  };
  // React moves the line on the page, which would end a drag that its own grip
  // listens to. So the whole window listens.
  useEffect(() => {
    if (dragged === null) return;
    const drag = ({ clientY: y }: PointerEvent) => {
      const from = value.findIndex(({ key }) => key === dragged);
      const to = [...(lines.current?.children ?? [])].findIndex((line) => {
        const { top, bottom } = line.getBoundingClientRect();
        return y >= top && y < bottom;
      });
      if (to !== -1) move(from, to);
    };
    const end = () => setDragged(null);
    window.addEventListener("pointermove", drag);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    return () => {
      window.removeEventListener("pointermove", drag);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
  });

  return (
    <ul ref={lines} className="space-y-2 empty:hidden">
      {value.map((item, index) => {
        const own = placeIn(place, index);
        const { title: name, about } = itemInWords(schema, item.form, sources);
        const { text, style } = exampleOf(schema, item.form);
        const isOpen = opened === own;
        const missing = problemIn(
          missingIn(shownSettings(schema, item.form), item.form, sheet),
        );
        const problem = problemIn(messagesIn(problems, own)) ?? missing;
        const isWrong = problem !== undefined;
        const example = (className: string) =>
          text === "" ? null : (
            <span className={cn("item-example", className)} style={style}>
              {text}
            </span>
          );
        return (
          <li
            key={item.key}
            className="item-card"
            data-open={isOpen}
            data-wrong={isWrong}
            data-problem={problem}
            data-dragged={dragged === item.key}
          >
            {isOrdered ? (
              <button
                type="button"
                className="item-grip"
                aria-label={`Move ${itemName} ${index + 1}`}
                title="Drag, or use the arrow keys"
                onPointerDown={() => setDragged(item.key)}
                onKeyDown={(event) => {
                  const by = { ArrowUp: -1, ArrowDown: 1 }[event.key];
                  if (!by) return;
                  event.preventDefault();
                  move(index, index + by);
                }}
              >
                <GripVertical className="size-4" />
              </button>
            ) : null}
            <button
              type="button"
              className="item-open"
              aria-expanded={isOpen}
              onClick={() => open(isOpen ? null : own)}
            >
              <span className="wrap-anywhere font-medium">{name}</span>
              <span className="wrap-anywhere text-muted-foreground text-[13px]">
                {about}
              </span>
              {example("")}
              {isWrong ? (
                <CircleAlert
                  aria-label="Something is wrong here"
                  className="size-4 text-destructive"
                />
              ) : (
                <ChevronRight aria-hidden className="size-4 text-primary" />
              )}
            </button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-8 text-muted-foreground"
              aria-label={`Remove ${itemName} ${index + 1}`}
              onClick={() => change(value.filter((one) => one !== item))}
            >
              <Trash2 className="size-4" />
            </Button>
            {/* Its card says it at the field itself. */}
            {isOpen ? null : <PopUp problem={missing} />}
            {isOpen ? (
              <SidePanel
                title={title}
                onClose={() => open(null)}
                foot={<Done onClick={() => open(null)} />}
              >
                <div className="space-y-4">
                  <Settings
                    schema={schema}
                    form={item.form}
                    onChange={(form) =>
                      onChange(
                        value.map((one) =>
                          one === item ? { ...item, form } : one,
                        ),
                      )
                    }
                    place={own}
                  />
                  {text === "" ? null : (
                    <div className="space-y-1.5">
                      <p className="text-[13px] text-muted-foreground">
                        Preview
                      </p>
                      {example("w-full py-2.5")}
                    </div>
                  )}
                </div>
              </SidePanel>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

export const Done = ({ onClick }: { onClick: () => void }) => (
  <Button type="button" className="min-w-20" onClick={onClick}>
    Done
  </Button>
);

/** Conditions about a row. Each one is a column and a question about it. */
export function RowMatchField({
  setting: { schema, field },
  value,
  onChange,
  place,
  control,
  Settings,
}: FieldProps<ListItem[]> & { Settings: Settings }) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset has a look of its own
    <div
      role="group"
      {...control}
      aria-label={schema.title}
      className="space-y-3"
    >
      {value.map((item, index) => (
        // biome-ignore lint/a11y/useSemanticElements: a fieldset has a look of its own
        <div
          key={item.key}
          role="group"
          aria-label={`Condition ${index + 1}`}
          className="space-y-3"
        >
          {index > 0 ? (
            <div className="flex items-center gap-3 font-semibold text-muted-foreground text-xs before:flex-1 before:border-border before:border-t after:flex-1 after:border-border after:border-t">
              AND
            </div>
          ) : null}
          <Settings
            remove={
              value.length > Number(schema.minItems ?? 0) ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="mt-1 size-8"
                  onClick={() => onChange(value.filter((one) => one !== item))}
                  aria-label={`Remove condition ${index + 1}`}
                >
                  <X />
                </Button>
              ) : null
            }
            schema={schema.items ?? {}}
            form={item.form}
            onChange={(form) =>
              onChange(
                value.map((one) => (one === item ? { ...item, form } : one)),
              )
            }
            place={placeIn(place, index)}
          />
        </div>
      ))}
      <Button
        type="button"
        variant="link"
        className="add-button"
        onClick={() => onChange([...value, newItem(schema, field)])}
      >
        <Plus className="size-4" />
        Add condition
      </Button>
    </div>
  );
}

/** An item that is a single field, such as the name of a field of the body. */
function SingleItem({
  schema,
  item,
  place,
  label,
  onChange,
  fieldOf,
  children,
}: {
  schema: DescribedSchema;
  item: ListItem;
  place: string;
  label: string;
  onChange: (form: Form) => void;
  fieldOf: FieldOf;
  children: ReactNode;
}) {
  const id = useId();
  const messages = useProblems(place);
  const [setting] = settingsOf(schema);
  if (!setting) return null;
  const Field = fieldOf(setting.field.kind);
  return (
    <div className="space-y-1" data-problem={problemIn(messages)}>
      <div className="flex items-center gap-2">
        <Label id={`${id}-label`} htmlFor={id} className="sr-only">
          {label}
        </Label>
        <div className="min-w-0 flex-1">
          <Field
            setting={setting}
            place={place}
            value={item.form.values[ITSELF] ?? ""}
            onChange={(value) =>
              onChange({ ...item.form, values: { [ITSELF]: value } })
            }
            values={null}
            control={{
              id,
              "aria-invalid": messages.length > 0,
              "aria-describedby":
                messages.length > 0 ? `${id}-messages` : undefined,
            }}
          />
        </div>
        {children}
      </div>
      <Messages id={`${id}-messages`} messages={messages} />
    </div>
  );
}

const capitalized = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);
