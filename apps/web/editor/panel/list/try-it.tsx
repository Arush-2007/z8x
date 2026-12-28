"use client";

import type { JsonObject } from "@z8x/core/contracts";
import type { Tried } from "@z8x/core/node-format";
import { replaceReferences } from "@z8x/core/references";
import { ArrowRightIcon } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Input } from "../../../components/ui/input";
import type { Setting } from "../form";
import { usePanel } from "../panel-context";
import type { PickerSource } from "../picker/picker-sources";
import { tryItem } from "../requests";

/** A person types faster than this, so it asks only when they stop. */
const PAUSE = 250;

/** What the items of a list make of an example, one line for each. */
export function TryIt({
  setting,
  items,
}: {
  /** The list. It is one of the settings of the node itself. */
  setting: Setting;
  /** As they would be saved, but with the names of steps in the references. */
  items: { key: string; label: string; item: JsonObject }[];
}) {
  const { sources } = usePanel();
  const { field, name } = setting;
  const { tryIt } = field.kind === "list" ? field : {};
  if (!tryIt || items.length === 0) return null;
  const { title, help, example = "", exampleFrom } = tryIt;
  return (
    <section
      aria-label={title}
      className="space-y-2 rounded-lg bg-[#ebf7f0] p-3.5 text-[#116449] dark:bg-[#11312c] dark:text-[#80d6b4]"
    >
      <h4 className="font-medium text-sm">{title}</h4>
      {items.map(({ key, label, item }) => (
        <Line
          key={key}
          setting={name}
          label={label}
          item={item}
          start={
            exampleFrom ? lastText(item[exampleFrom], sources) : { example }
          }
        />
      ))}
      {help ? <p className="text-muted-foreground text-xs">{help}</p> : null}
    </section>
  );
}

function Line({
  setting,
  label,
  item,
  start,
}: {
  setting: string;
  label: string;
  item: JsonObject;
  start: { example: string };
}) {
  const id = useId();
  /** Null until a person types here, so that it follows the text above. */
  const [typed, setTyped] = useState<string | null>(null);
  const example = typed ?? start.example;
  const { tried, problem } = useTried(setting, item, example);
  const note = problem ?? tried?.note;
  return (
    <div>
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2.5">
        <Input
          autoComplete="off"
          aria-label={label}
          aria-describedby={note ? `${id}-note` : undefined}
          placeholder="Type an example"
          className="bg-card text-foreground"
          value={example}
          onChange={(event) => setTyped(event.target.value)}
        />
        <ArrowRightIcon aria-hidden className="size-4" />
        <output
          aria-live="polite"
          aria-label={`${label}: result`}
          className="wrap-anywhere max-h-40 overflow-y-auto whitespace-pre-wrap font-semibold text-sm"
        >
          {tried ? tried.text || "Empty" : null}
        </output>
      </div>
      {note ? (
        <p id={`${id}-note`} className="mt-1.5 text-muted-foreground text-xs">
          {note}
        </p>
      ) : null}
    </div>
  );
}

/** Keeps the last answer until the next one comes, so that nothing blinks. */
function useTried(setting: string, item: JsonObject, example: string) {
  const { type, version } = usePanel().node;
  const [state, setState] = useState<{
    tried: Tried | null;
    problem?: string;
  }>({ tried: null });
  const isEmpty = example.trim() === "";
  const asked = JSON.stringify({ type, version, setting, item, example });
  useEffect(() => {
    if (isEmpty) return;
    let isWaiting = true;
    const timer = setTimeout(async () => {
      const answer = await tryItem(JSON.parse(asked));
      if (!isWaiting) return;
      setState(
        "problem" in answer
          ? { tried: null, problem: answer.problem }
          : { tried: answer.tried },
      );
    }, PAUSE);
    return () => {
      isWaiting = false;
      clearTimeout(timer);
    };
  }, [asked, isEmpty]);
  return isEmpty ? { tried: null } : state;
}

/** The text with what the earlier steps gave last, or nothing if one is unknown. */
function lastText(text: unknown, sources: PickerSource[]): { example: string } {
  if (typeof text !== "string") return { example: "" };
  let isKnown = true;
  const example = replaceReferences(text, ({ stepId: name, path }) => {
    const found = sources
      .find(({ label }) => label === name)
      ?.fields.find((field) => field.path === `${name}.${path}`);
    if (!found?.example) isKnown = false;
    return found?.example ?? "";
  });
  return { example: isKnown ? example : "" };
}
