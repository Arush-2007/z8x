"use client";

import { type ReactNode, useState } from "react";
import { LongText } from "../components/long-text";
import { Button } from "../components/ui/button";
import {
  DataSection,
  ItemsTable,
  Note,
  SentItemData,
  SourceTables,
} from "./data-view";
import type { RunView, StepLine } from "./run-view";
import { StepStatusIcon } from "./status-icon";
import type { Items, SentItem, StepData } from "./step-data";
import { UnsureItem } from "./unsure-item";
import { useStepData } from "./use-step-data";

export function StepRow({
  run,
  step,
  icon,
}: {
  run: RunView;
  step: StepLine;
  icon: ReactNode;
}) {
  // There is nothing else to see about an event.
  const [isOpen, setIsOpen] = useState(run.event !== null);
  // Nobody should have to look for a question that holds up the run.
  const isAsking = run.status === "paused" && step.unsure > 0;
  const data = useStepData(
    { runId: run.id, stepId: step.id, version: step.version },
    isOpen || isAsking,
  );
  const isLoaded = typeof data === "object";
  return (
    <li
      // The emails about a run link to it.
      id={`step-${step.id}`}
      className="scroll-mt-6 rounded-md border p-3 target:border-primary target:ring-2 target:ring-primary/20"
      aria-label={step.name}
    >
      <div className="flex items-center gap-2">
        <StepStatusIcon step={step} />
        {icon}
        <LongText label="Name" className="text-sm font-medium">
          {step.name}
        </LongText>
        {step.nodeName && (
          <span className="shrink-0 text-xs text-muted-foreground">
            {step.nodeName}
          </span>
        )}
        {step.duration && (
          <span className="ml-auto text-xs text-muted-foreground">
            {step.duration}
          </span>
        )}
      </div>

      {step.error && !isAsking && (
        <p className="mt-2 break-words font-mono text-sm text-red-700 dark:text-red-400">
          {step.error}
        </p>
      )}
      {run.isOver && step.unsure > 0 && (
        <p className="mt-2 text-sm">
          {step.unsure === 1 ? "One item" : `${step.unsure} items`} may have
          arrived. Look in the app before you run this again.
        </p>
      )}
      {isAsking && isLoaded && (
        <div className="mt-3 space-y-2">
          {data.unsure.map((item) => (
            <UnsureItem
              key={item.itemIndex}
              runId={run.id}
              stepId={step.id}
              item={item}
            />
          ))}
        </div>
      )}

      <Button
        variant="ghost"
        size="sm"
        className="mt-2 h-7 px-2"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
      >
        {isOpen ? "Hide data" : "Show input / output"}
      </Button>
      {isOpen && (
        <div className="mt-2 space-y-3">
          {isLoaded ? (
            <StepDataView run={run} step={step} data={data} />
          ) : (
            <Note isError={data === "failed"}>
              {data === "failed"
                ? "This data could not be loaded. Close it and open it again."
                : "Loading…"}
            </Note>
          )}
        </div>
      )}
    </li>
  );
}

/** One item is shown as it is, and several as a list. */
const rawOf = ({ raw, count }: Items) => (count === 1 ? raw[0] : raw);

function StepDataView({
  run,
  step,
  data,
}: {
  run: RunView;
  step: StepLine;
  data: StepData;
}) {
  const { input, output, failed, failedCount, unsure } = data;
  if (input.kind === "start") {
    return (
      <>
        <DataSection
          label="Input"
          raw={typeof output === "object" && output ? rawOf(output) : undefined}
        >
          <Output output={output} step={step} isRunOver={run.isOver} />
        </DataSection>
        <DataSection label="Output">
          <p className="text-sm">
            {input.isPart
              ? "The run was split here, and goes on with this item."
              : "Workflow was triggered."}
          </p>
        </DataSection>
      </>
    );
  }
  return (
    <>
      <DataSection
        label="Input"
        raw={
          input.kind === "settings"
            ? rawOf(input.settings)
            : Object.fromEntries(
                input.sources.map((source) => [source.name, rawOf(source)]),
              )
        }
      >
        {input.kind === "settings" ? (
          <ItemsTable items={input.settings} />
        ) : (
          <SourceTables sources={input.sources} />
        )}
      </DataSection>
      <DataSection
        label="Output"
        raw={typeof output === "object" && output ? rawOf(output) : undefined}
      >
        <Output output={output} step={step} isRunOver={run.isOver} />
      </DataSection>
      {failed.length > 0 && (
        <DataSection label={`Failed items (${failedCount})`}>
          <SentItems items={failed} count={failedCount} />
        </DataSection>
      )}
      {/* Before that, they are above, with the buttons. */}
      {run.isOver && unsure.length > 0 && (
        <DataSection label={`Items that may have arrived (${unsure.length})`}>
          <SentItems items={unsure} count={unsure.length} />
        </DataSection>
      )}
    </>
  );
}

function SentItems({ items, count }: { items: SentItem[]; count: number }) {
  return (
    <div className="space-y-2">
      {items.map((item) => (
        <div key={item.itemIndex} className="rounded-md border p-2">
          <p className="mb-2 break-words text-sm">
            <span className="font-medium">Item {item.itemIndex + 1}</span>{" "}
            <span className="font-mono text-red-700 dark:text-red-400">
              {item.error}
            </span>
          </p>
          <SentItemData item={item} />
        </div>
      ))}
      {count > items.length && (
        <p className="text-xs italic text-muted-foreground">
          Only the first {items.length} are shown.
        </p>
      )}
    </div>
  );
}

function Output({
  output,
  step,
  isRunOver,
}: {
  output: StepData["output"];
  step: StepLine;
  isRunOver: boolean;
}) {
  if (output === "too-large") return <Note>Too large to show.</Note>;
  if (output === "answer-lost") {
    return (
      <Note>
        A person said that this arrived, so what the app answered is not known.
      </Note>
    );
  }
  if (output) return <ItemsTable items={output} />;
  if (step.state === "error" && !step.wasCutOff) {
    return <Note isError>This node failed, so it produced no output.</Note>;
  }
  return (
    <Note>
      {isRunOver
        ? "The run ended before this step had an output."
        : "Nothing yet."}
    </Note>
  );
}
