"use client";

import { EyeIcon } from "lucide-react";
import { useState } from "react";
import { LongText } from "../../../components/long-text";
import { Button } from "../../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../../../components/ui/dialog";
import type { FieldProps } from "../fields/field-props";
import { type ListItem, saveForm } from "../form";
import { ItemPages } from "../list/item-pages";
import { WithoutReferences } from "../panel-context";
import { useSheet } from "../sheet/sheet-context";
import { Look, SheetPreview, Swatches } from "./previews";
import { RuleSettings } from "./rule-settings";
import { lookInWords, missingColumn, ruleIn, ruleInWords } from "./rule-text";

/** The rules that colour a tab, in the order in which Google asks them. */
export function ColourRulesField(props: FieldProps<ListItem[]>) {
  const { value, setting } = props;
  const { schema } = setting;
  const { seen } = useSheet();
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const items = schema.items ?? {};
  const columns = seen?.columns ?? [];
  const canAdd = columns.length > 0;

  const rules = value.map(({ key, form }, index) => {
    const rule = ruleIn(saveForm(items, form, () => undefined));
    const words = ruleInWords(rule, schema);
    const missing = missingColumn(rule, columns);
    return {
      key,
      rule,
      words,
      title: rule.name || words || `Rule ${index + 1}`,
      problem:
        missing === undefined
          ? undefined
          : `“${missing}” is no longer in this tab. Choose another column.`,
    };
  });

  return (
    <WithoutReferences>
      <ItemPages
        field={props}
        itemName="rule"
        // Below a chosen tab there is a line already.
        className={seen?.tab ? undefined : "border-t pt-5"}
        lines={rules.map(({ rule, words, title, problem }) => ({
          title,
          summary: rule.name ? (
            <LongText label="Rows">{words}</LongText>
          ) : undefined,
          problem,
          picture: <Look rule={rule} />,
          pictureInWords: lookInWords(rule),
        }))}
        note="The first matching rule wins. Drag to reorder."
        folded={<Swatches rules={rules.map(({ rule }) => rule)} />}
        canAdd={canAdd}
        empty={{
          title: "No rules yet",
          text: canAdd
            ? "Choose which rows to colour and how they should look. Without rules, the step takes its colours out of the tab."
            : "Choose an account, spreadsheet and tab to get started.",
          picture: <NoRules />,
        }}
        footer={
          canAdd ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsPreviewOpen(true)}
            >
              <EyeIcon className="size-4" />
              Preview rules
            </Button>
          ) : null
        }
        deleteNote="Another rule may then colour the same rows."
        page={({ form, place, onChange }) => (
          <RuleSettings
            schema={items}
            form={form}
            columns={columns}
            place={place}
            onChange={onChange}
          />
        )}
      />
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
    </WithoutReferences>
  );
}

/** Three rows in three colours. */
const NoRules = () => (
  <div
    aria-hidden
    className="grid w-18 gap-0.5 rounded-md border bg-white p-1.5"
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
