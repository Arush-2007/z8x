"use client";

import { inOrder } from "@z8x/core/references";
import { ChevronDownIcon, SearchIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { LongText } from "../../components/long-text";
import { toast } from "../../components/toast";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../components/ui/dialog";
import { Input } from "../../components/ui/input";
import { cn } from "../../lib/utils";
import { Choice } from "../choice";
import { useEditor } from "../editor-context";
import { useValue } from "../lib/value";
import {
  type PickerSource,
  pickerSources,
} from "../panel/picker/picker-sources";
import { useGivenFields } from "../panel/picker/use-given-fields";
import { StepIcon } from "../step-icon";
import { findValues, pathIn, type RunName, shownValue } from "./values";

/** Asks which value tells the runs of this workflow apart. */
export function NameRunsDialog({ onClose }: { onClose: () => void }) {
  const { session, nodeOf, workflowId } = useEditor();
  const workflowName = useValue(session.name);
  const { draft } = session;
  const [way, setWay] = useState<"number" | "value">(
    draft.runName ? "value" : "number",
  );
  const [chosen, setChosen] = useState<RunName | null>(draft.runName ?? null);
  const [isChoosing, setIsChoosing] = useState(false);

  const steps = useMemo(
    () =>
      inOrder(draft).flatMap((step) => {
        const node = nodeOf(step);
        return node ? [{ step, node }] : [];
      }),
    [draft, nodeOf],
  );
  const { given, problem } = useGivenFields(
    workflowId,
    steps.map(({ step }) => step.id),
  );
  const sources = useMemo(() => pickerSources(steps, given), [steps, given]);
  const names = new Map(draft.steps.map(({ id, name }) => [id, name]));
  const value = chosen && shownValue(sources, names, chosen);
  const isReady = way === "number" || value !== null;

  const save = () => {
    const runName = way === "value" && chosen ? chosen : undefined;
    // The canvas may have changed without having told of it yet.
    session.readCanvas();
    if (
      JSON.stringify(runName) !==
      JSON.stringify(session.draft.runName ?? undefined)
    ) {
      session.saveNextAtOnce();
      session.commit({ ...session.draft, runName });
      toast.success("New runs get this name once the workflow is published.");
    }
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Name each run</DialogTitle>
          <DialogDescription>
            What is different in every run? Choose the value that tells your
            runs apart, such as an order number, a job card number or a
            customer’s name. Each run is then named after it.
          </DialogDescription>
        </DialogHeader>
        <Choice
          label="How runs are named"
          value={way}
          disabled={false}
          onChange={setWay}
          options={[
            { value: "number", title: "Number the runs 1, 2, 3" },
            { value: "value", title: "Use a value from the workflow" },
          ]}
        />
        {way === "value" && chosen && !value && (
          <p className="text-sm text-destructive">
            The step that gave this value no longer exists. Choose another one.
          </p>
        )}
        {way === "value" &&
          (value && !isChoosing ? (
            <ChosenValue {...value} onChange={() => setIsChoosing(true)} />
          ) : (
            <ValueList
              sources={sources}
              problem={problem}
              chosen={value && chosen}
              onChoose={(next) => {
                setChosen(next);
                setIsChoosing(false);
              }}
            />
          ))}
        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">Preview</p>
          <p className="font-medium">
            <LongText label="Name">
              {`${workflowName}_${
                way === "value" && value
                  ? value.example || `[${value.field}]`
                  : "#12"
              }`}
            </LongText>
          </p>
          <p className="pt-1 text-xs text-muted-foreground">
            The name stays on the dashboard for one year.
          </p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!isReady} onClick={save}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ChosenValue({
  step,
  field,
  onChange,
}: {
  step: string;
  field: string;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      title="Choose another value"
      className="flex w-full items-center gap-2 rounded-md border px-3 py-2 text-left text-sm hover:bg-accent"
      onClick={onChange}
    >
      <span className="min-w-0 flex-1 break-words">
        {step} › {field}
      </span>
      <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" />
    </button>
  );
}

function ValueList({
  sources,
  problem,
  chosen,
  onChoose,
}: {
  sources: PickerSource[];
  /** Why there are fewer values than there could be. */
  problem: string | null;
  chosen: RunName | null;
  onChoose: (value: RunName) => void;
}) {
  const [typed, setTyped] = useState("");
  const found = findValues(sources, typed);
  const note = problem ?? sources.find(({ note }) => note)?.note;
  return (
    <div className="space-y-2">
      <div className="relative">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          aria-label="Find a value"
          placeholder="Find a value"
          className="pl-9"
          autoFocus
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
      </div>
      <section
        aria-label="Values"
        className="themed-scrollbar max-h-56 overflow-y-auto rounded-md border p-1"
      >
        {found.length === 0 && (
          <p className="break-words px-2 py-4 text-center text-sm text-muted-foreground">
            {sources.length === 0
              ? "Add a step first. The values that it gives stand here then."
              : `No value fits “${typed.trim()}”.`}
          </p>
        )}
        {found.map((source) => (
          <div key={source.key} className="pb-1">
            <h3 className="flex items-center gap-2 px-2 py-1.5 text-xs font-medium text-muted-foreground">
              <StepIcon node={source.node} />
              <span className="min-w-0 break-words">{source.label}</span>
            </h3>
            <ul>
              {source.fields.map((field) => {
                const path = pathIn(source, field);
                const isChosen =
                  chosen?.stepId === source.key && chosen.path === path;
                return (
                  <li key={path}>
                    <button
                      type="button"
                      aria-pressed={isChosen}
                      className={cn(
                        "flex w-full flex-wrap items-baseline gap-x-2 rounded-sm py-1.5 pr-2 pl-8 text-left text-sm hover:bg-accent",
                        isChosen && "bg-accent",
                      )}
                      onClick={() => onChoose({ stepId: source.key, path })}
                    >
                      <span className="min-w-0 break-words">{field.label}</span>
                      {/* Two fields of one step can have the same name. */}
                      {path !== field.label && (
                        <span className="min-w-0 break-all font-mono text-xs text-muted-foreground">
                          {path}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </section>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}
