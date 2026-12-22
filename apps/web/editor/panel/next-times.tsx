"use client";

import type { DescribedSchema } from "@z8x/core/node-format";
import { useEffect, useState } from "react";
import type { Form } from "./form";
import { settingsOf } from "./form";
import { type Answer, type NextTimes, readNextTimes } from "./requests";

const WAIT_MS = 300;

/** When a schedule runs next, calculated by the server that will start it. */
export function NextRuns({
  schema,
  form,
}: {
  schema: DescribedSchema;
  form: Form;
}) {
  const textOf = (kind: "schedule" | "time-zone") => {
    const setting = settingsOf(schema).find(({ field }) => field.kind === kind);
    return String(form.values[setting?.name ?? ""] ?? "").trim();
  };
  const cron = textOf("schedule");
  const timeZone = textOf("time-zone");
  const [answer, setAnswer] = useState<Answer<NextTimes> | null>(null);

  useEffect(() => {
    if (cron === "") return;
    let isLatest = true;
    const timer = setTimeout(async () => {
      const next = await readNextTimes(cron, timeZone);
      if (isLatest) setAnswer(next);
    }, WAIT_MS);
    return () => {
      isLatest = false;
      clearTimeout(timer);
    };
  }, [cron, timeZone]);

  return (
    <div
      aria-live="polite"
      className="rounded-md border bg-muted/40 p-3 text-sm"
    >
      {cron === "" ? (
        <span className="text-muted-foreground">Enter a schedule above.</span>
      ) : answer === null ? (
        <span className="text-muted-foreground">Resolving next run…</span>
      ) : "problem" in answer ? (
        <span className="text-destructive">{answer.problem}</span>
      ) : (
        <div className="space-y-1">
          <p className="text-muted-foreground">
            Next runs ({answer.timeZone}):
          </p>
          <ol>
            {answer.times.map((time) => (
              <li key={time}>{inZone(time, answer.timeZone)}</li>
            ))}
          </ol>
          <p className="font-mono text-muted-foreground text-xs">{cron}</p>
        </div>
      )}
    </div>
  );
}

const inZone = (time: string, timeZone: string) =>
  new Date(time).toLocaleString(undefined, {
    timeZone,
    weekday: "short",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
