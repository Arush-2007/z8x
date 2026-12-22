import { Label } from "../../components/ui/label";
import { RadioGroup, RadioGroupItem } from "../../components/ui/radio-group";

export interface Option<Value extends string> {
  value: Value;
  title: string;
  /** What it does, below the title. */
  text?: string;
}

/** A question with a few answers, of which one is always chosen. */
export function Choice<Value extends string>({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  value: Value;
  options: Option<Value>[];
  disabled: boolean;
  onChange: (value: Value) => void;
}) {
  return (
    <RadioGroup
      aria-label={label}
      value={value}
      disabled={disabled}
      onValueChange={(next) => onChange(next as Value)}
      className="gap-2"
    >
      {options.map(({ value, title, text }) => (
        <Label
          key={value}
          className="items-start gap-3 rounded-md border p-3 font-normal leading-normal has-data-[state=checked]:border-primary"
        >
          <RadioGroupItem
            value={value}
            // Its usual border can hardly be seen on a dialog.
            className="mt-0.5 border-muted-foreground/60"
          />
          <span className="min-w-0">
            <span className="block font-medium">{title}</span>
            {text && (
              <span className="block text-muted-foreground">{text}</span>
            )}
          </span>
        </Label>
      ))}
    </RadioGroup>
  );
}
