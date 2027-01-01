"use client";

import { Delete } from "lucide-react";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import { Textarea } from "../../../components/ui/textarea";
import { cn } from "../../../lib/utils";
import { newRow, type Row, type Setting } from "../form";
import { caretIn, writeAndFocus } from "../insert";
import { Messages } from "../message";
import { useProblems } from "../panel-context";
import { written } from "../picker/picker-sources";
import { useVariableField } from "../picker/use-variable-field";
import { VariablePicker } from "../picker/variable-picker";
import type { FieldProps } from "./field-props";
import { applyBackspace, nextBracket } from "./keypad";
import { renameIn, shortNameFor, writtenIn } from "./short-names";
import { ValuesList } from "./values-list";

/**
 * A formula or code. Neither can hold a reference, so what the person picks goes
 * into a second setting, which holds the values by name.
 */
export interface ProgramProps extends FieldProps<string> {
  /** Null when the node has no setting for them. */
  values: {
    title: string;
    rows: Row[];
    /** Changes the text and its values in one go. */
    onChange: (text: string, rows: Row[]) => void;
  } | null;
}

type VariableField = Pick<ReturnType<typeof useVariableField>, "insert">;

/** Writes the name of a picked field, and adds it to the values if it is new. */
function pickInto(
  { insert }: VariableField,
  { setting, values }: ProgramProps,
  path: string,
) {
  if (!values) return insert(path);
  const kind = kindOf(setting);
  const reference = written(path);
  const known = values.rows.find((row) => row.value === reference);
  if (known) return insert(writtenIn(kind, known.name));
  const names = values.rows.map(({ name }) => name);
  const name = shortNameFor(path, names);
  insert(writtenIn(kind, name), (text) =>
    values.onChange(text, [...values.rows, newRow(name, reference)]),
  );
}

const kindOf = ({ field }: Setting) =>
  field.kind === "code" ? "code" : "formula";

function Values({ setting, value, values }: ProgramProps) {
  if (!values) return null;
  return (
    <ValuesList
      title={values.title}
      values={values.rows}
      onChange={(rows) => values.onChange(value, rows)}
      onRename={(row, name) =>
        values.onChange(
          renameIn(kindOf(setting), value, row.name, name),
          values.rows.map((v) => (v === row ? { ...v, name } : v)),
        )
      }
    />
  );
}

export function CodeField(props: ProgramProps) {
  const { setting, value, control, onChange } = props;
  const field = useVariableField<HTMLTextAreaElement>({
    value,
    onChange,
    // In a narrow window the list lies over the code.
    opensOnFocus: false,
  });
  return (
    <div className="min-w-0 space-y-4">
      <div ref={field.fieldRef} className="min-w-0">
        <Textarea
          {...control}
          {...field.control}
          aria-label={setting.schema.title}
          placeholder={setting.field.placeholder}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          rows={12}
          className="min-h-[16rem] resize-y overflow-auto whitespace-pre font-mono text-sm"
        />
        <VariablePicker
          {...field.picker}
          onPick={(path) => pickInto(field, props, path)}
          buttonClassName="add-button"
          buttonText="Insert a field"
        />
      </div>
      <Values {...props} />
    </div>
  );
}

const KEY = "h-12 min-w-0 px-1 text-base font-medium";

/** What each key types. Signs have spaces, so that a formula reads well. */
const FUNCTION_KEYS = [
  ["round", "round("],
  ["floor", "floor("],
  ["ceil", "ceil("],
  ["abs", "abs("],
  [",", ", "],
] as const;
const NUMBER_KEYS = [
  ["7", "7"],
  ["8", "8"],
  ["9", "9"],
  ["×", " * "],
  ["4", "4"],
  ["5", "5"],
  ["6", "6"],
  ["−", " - "],
  ["1", "1"],
  ["2", "2"],
  ["3", "3"],
  ["+", " + "],
  ["0", "0"],
  [".", "."],
] as const;

export function FormulaField(props: ProgramProps) {
  const { setting, value, control, onChange, place } = props;
  const messages = useProblems(place);
  const field = useVariableField<HTMLInputElement>({
    value,
    onChange,
    opensOnFocus: false,
  });
  const backspace = () => {
    const display = field.controlRef.current;
    const names = props.values?.rows.map(({ name }) => name) ?? [];
    const result = applyBackspace(value, caretIn(display, value), names);
    if (result.value === value) return;
    writeAndFocus(display, () => onChange(result.value), result.caret);
  };
  const insertBracket = () =>
    field.insert(
      nextBracket(value, caretIn(field.controlRef.current, value).start),
    );

  return (
    <div className="min-w-0 space-y-4">
      <div ref={field.fieldRef}>
        <Input
          {...control}
          {...field.control}
          aria-label={setting.schema.title}
          placeholder={setting.field.placeholder}
          autoComplete="off"
          spellCheck={false}
          className="h-12 text-right font-mono"
        />
      </div>

      <div className="min-h-10 overflow-hidden rounded-md bg-muted/50 px-3 py-2">
        {messages.length > 0 ? (
          <Messages id={control["aria-describedby"]} messages={messages} />
        ) : (
          <p className="text-muted-foreground text-sm">
            {value.trim() === ""
              ? "Nothing to calculate yet."
              : "Calculated when the workflow runs."}
          </p>
        )}
      </div>

      <div className="grid min-w-0 grid-cols-5 gap-2">
        {FUNCTION_KEYS.map(([label, text]) => (
          <Button
            key={label}
            type="button"
            variant="ghost"
            className="h-9 min-w-0 px-1 font-mono text-muted-foreground text-xs"
            onClick={() => field.insert(text)}
          >
            {label}
          </Button>
        ))}
      </div>

      <div className="grid min-w-0 grid-cols-4 gap-2">
        <Button
          type="button"
          variant="secondary"
          className={KEY}
          onClick={() => onChange("")}
        >
          C
        </Button>
        <Button
          type="button"
          variant="secondary"
          className={KEY}
          onClick={insertBracket}
        >
          ( )
        </Button>
        <Button
          type="button"
          variant="secondary"
          className={KEY}
          title="Remainder after dividing"
          onClick={() => field.insert(" % ")}
        >
          %
        </Button>
        <Button
          type="button"
          variant="secondary"
          className={KEY}
          onClick={() => field.insert(" / ")}
        >
          ÷
        </Button>
        {NUMBER_KEYS.map(([label, text]) => (
          <Button
            key={label}
            type="button"
            variant={text.startsWith(" ") ? "secondary" : "outline"}
            className={KEY}
            onClick={() => field.insert(text)}
          >
            {label}
          </Button>
        ))}
        <VariablePicker
          {...field.picker}
          onPick={(path) => pickInto(field, props, path)}
          buttonClassName={cn(KEY, "size-full")}
        />
        <Button
          type="button"
          variant="secondary"
          className={KEY}
          onClick={backspace}
          aria-label="Delete the last entry"
        >
          <Delete className="size-4" />
        </Button>
      </div>
      <Values {...props} />
    </div>
  );
}
