"use client";

import { CircleCheck } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "../../../components/ui/button";
import { Checkbox } from "../../../components/ui/checkbox";
import { Label } from "../../../components/ui/label";
import { RadioGroup, RadioGroupItem } from "../../../components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../../components/ui/select";
import { StepIcon } from "../../step-icon";
import type { Row } from "../form";
import { usePanel } from "../panel-context";
import type { PickerField } from "../picker/picker-sources";
import { SidePanel } from "../side-panel";
import { type Automatic, matchByName } from "./match-columns";

/** Fills empty columns with the fields of the same name of one earlier step. */
export function AutoMap({
  columns,
  rows,
  taken,
  canCreate,
  onApply,
  onClose,
}: {
  columns: string[];
  rows: Row[];
  /** The columns that get their value in another way. */
  taken: string[];
  canCreate: boolean;
  onApply: (matches: Automatic["matches"], created: PickerField[]) => void;
  onClose: () => void;
}) {
  const id = useId();
  const { sources } = usePanel();
  const found = sources.map((source) => ({
    source,
    ...matchByName(columns, rows, taken, source),
  }));
  const [best] = found.toSorted((a, b) => b.matches.length - a.matches.length);
  const [chosen, setChosen] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  /** Fields that get no column of their own, by their paths. */
  const [left, setLeft] = useState<string[]>([]);
  const now = found.find(({ source }) => source.key === chosen) ?? best;
  const created =
    now?.unmatched.filter(
      ({ path }) => canCreate && isCreating && !left.includes(path),
    ) ?? [];
  if (!now) {
    return (
      <SidePanel title="Auto-map" onClose={onClose}>
        <p className="text-muted-foreground text-sm">
          No previous steps are connected before this one yet.
        </p>
      </SidePanel>
    );
  }
  const { matches, unmatched, source } = now;
  return (
    <SidePanel
      title="Auto-map"
      onClose={onClose}
      foot={
        <Button
          type="button"
          className="min-w-20"
          disabled={matches.length + created.length === 0}
          onClick={() => onApply(matches, created)}
        >
          Apply
        </Button>
      }
    >
      <div className="space-y-4 text-sm">
        <div className="grid gap-1.5">
          <Label
            htmlFor={id}
            className="font-normal text-[13px] text-muted-foreground"
          >
            Source
          </Label>
          <Select value={source.key} onValueChange={setChosen}>
            <SelectTrigger id={id} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {sources.map(({ key, label, node }) => (
                <SelectItem key={key} value={key}>
                  <StepIcon node={node} /> {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <p className="flex items-center gap-2 font-semibold">
            {matches.length > 0 ? (
              <CircleCheck className="size-4 text-emerald-600 dark:text-emerald-400" />
            ) : null}
            {counted(matches.length, "match", "matches")}
          </p>
          <p className="wrap-anywhere text-muted-foreground">
            {matches.length > 0
              ? matches.map(({ column }) => column).join(", ")
              : "No empty column has the name of a field."}
          </p>
        </div>
        {canCreate && unmatched.length > 0 ? (
          <div className="space-y-2 border-t pt-4">
            <p className="font-semibold">
              {counted(unmatched.length, "unmatched field", "unmatched fields")}
            </p>
            {isCreating ? null : (
              <p className="wrap-anywhere text-muted-foreground">
                {unmatched.map(({ label }) => label).join(", ")}
              </p>
            )}
            <RadioGroup
              aria-label="Unmatched fields"
              className="gap-1"
              value={isCreating ? "create" : "ignore"}
              onValueChange={(value) => setIsCreating(value === "create")}
            >
              <label htmlFor={`${id}-ignore`} className="radio-line">
                <RadioGroupItem id={`${id}-ignore`} value="ignore" />
                Ignore
              </label>
              <label htmlFor={`${id}-create`} className="radio-line">
                <RadioGroupItem id={`${id}-create`} value="create" />
                Create columns
              </label>
            </RadioGroup>
            {isCreating ? (
              <div className="space-y-2 pl-3">
                {unmatched.map(({ path, label }) => (
                  <label
                    key={path}
                    htmlFor={`${id}-${path}`}
                    className="wrap-anywhere flex items-center gap-2"
                  >
                    <Checkbox
                      id={`${id}-${path}`}
                      checked={!left.includes(path)}
                      onCheckedChange={(isOn) =>
                        setLeft(
                          isOn
                            ? left.filter((one) => one !== path)
                            : [...left, path],
                        )
                      }
                    />
                    {label}
                  </label>
                ))}
                <p className="step-note">
                  They are added to the sheet when this step first runs.
                </p>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </SidePanel>
  );
}

const counted = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;
