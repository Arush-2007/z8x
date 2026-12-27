"use client";

import type { DescribedSchema } from "@z8x/core/node-format";
import { BoldIcon, ItalicIcon, StrikethroughIcon } from "lucide-react";
import { useId } from "react";
import { Button } from "../../../components/ui/button";
import {
  type Form,
  type FormValue,
  placeIn,
  saveForm,
  settingsOf,
} from "../form";
import { Messages } from "../message";
import { useProblems } from "../panel-context";
import { SettingsForm } from "../settings-form";
import { ColourField } from "./colour-field";
import { StylePreview } from "./previews";
import { AUTOMATIC, hasStyle, NO_STYLE, ruleIn } from "./rule-text";

const TEXT_STYLES = [
  { name: "bold", Icon: BoldIcon },
  { name: "italic", Icon: ItalicIcon },
  { name: "strikethrough", Icon: StrikethroughIcon },
] as const;

/** The settings of one rule, with its style in one place. */
export function RuleSettings({
  schema,
  form,
  columns,
  place,
  onChange,
}: {
  /** Of one rule. */
  schema: DescribedSchema;
  form: Form;
  columns: string[];
  place: string;
  onChange: (form: Form) => void;
}) {
  const id = useId();
  const rule = ruleIn(saveForm(schema, form, () => undefined));
  const styleProblems = [
    ...useProblems(placeIn(place, "background")),
    ...useProblems(placeIn(place, "textColour")),
  ];

  const others: DescribedSchema = Object.assign({}, schema, {
    properties: Object.fromEntries(
      Object.entries(schema.properties ?? {}).filter(
        ([name]) => !Object.hasOwn(NO_STYLE, name),
      ),
    ),
  });
  const colours = settingsOf(schema).filter(
    ({ field }) => field.kind === "colour",
  );
  const set = (values: Record<string, FormValue>) =>
    onChange({ ...form, values: { ...form.values, ...values } });

  return (
    <>
      <SettingsForm
        schema={others}
        form={form}
        onChange={onChange}
        place={place}
      />

      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset has a look of its own */}
      <div role="group" aria-labelledby={`${id}-style`} className="space-y-2">
        <div className="flex min-h-5 items-center justify-between gap-3">
          <p id={`${id}-style`} className="font-medium text-sm">
            Style
          </p>
          {hasStyle(rule) ? (
            <Button
              type="button"
              variant="link"
              size="sm"
              className="h-auto px-0 py-0"
              onClick={() => set({ ...NO_STYLE })}
            >
              Clear style
            </Button>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {colours.map((setting) => (
            <div key={setting.name} className="min-w-36 flex-1">
              <ColourField
                setting={setting}
                place={placeIn(place, setting.name)}
                value={String(form.values[setting.name] ?? "")}
                onChange={(colour) => set({ [setting.name]: colour })}
                isSmall={false}
                control={{
                  id: `${id}-${setting.name}`,
                  "aria-invalid": styleProblems.length > 0,
                  "aria-describedby":
                    styleProblems.length > 0 ? `${id}-messages` : undefined,
                }}
                {...(setting.name === "background"
                  ? { none: "No fill" }
                  : { none: "Automatic", noneColour: AUTOMATIC })}
              />
            </div>
          ))}
          {TEXT_STYLES.map(({ name, Icon }) => (
            <Button
              key={name}
              type="button"
              variant="outline"
              size="icon"
              aria-label={schema.properties?.[name]?.title ?? name}
              aria-pressed={rule[name]}
              className="aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-primary"
              onClick={() => set({ [name]: !rule[name] })}
            >
              <Icon className="size-4" />
            </Button>
          ))}
        </div>
        <Messages id={`${id}-messages`} messages={styleProblems} />
      </div>

      <StylePreview rule={rule} columns={columns} />
    </>
  );
}
