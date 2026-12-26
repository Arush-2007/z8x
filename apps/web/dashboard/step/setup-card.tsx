"use client";

import { ChevronDownIcon, HistoryIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";
import { LongText } from "../../components/long-text";
import { Button } from "../../components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "../../components/ui/popover";
import { cn } from "../../lib/utils";
import { changed } from "../address";
import { Section } from "../section";
import type { StepPageView } from "./view";

/** The settings of the step, now or before a change. The editor changes them. */
export function Setup({
  title,
  setup: { choices, chosen, settings },
}: {
  title: string;
  setup: StepPageView["setup"];
}) {
  const query = useSearchParams();
  const path = usePathname();
  const [isOpen, setIsOpen] = useState(false);
  const shown = choices.find(({ number }) => number === chosen);
  return (
    <Section
      title={title}
      side={
        choices.length > 1 ? (
          <Popover open={isOpen} onOpenChange={setIsOpen}>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" className="bg-card">
                <HistoryIcon />
                {shown?.name}
                <ChevronDownIcon className="text-muted-foreground" />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-60 p-1.5">
              <p className="px-2 py-1.5 text-xs text-muted-foreground">
                When it was in use
              </p>
              <ul className="themed-scrollbar max-h-64 overflow-y-auto">
                {choices.map(({ number, name }, index) => (
                  <li key={number}>
                    <Link
                      href={`${path}${changed(query, { setup: index === 0 ? "" : String(number) })}`}
                      scroll={false}
                      aria-current={number === chosen ? "true" : undefined}
                      className={cn(
                        "block rounded-sm px-2 py-1.5 text-sm hover:bg-accent",
                        number === chosen && "font-medium text-primary",
                      )}
                      onClick={() => setIsOpen(false)}
                    >
                      {name}
                    </Link>
                  </li>
                ))}
              </ul>
            </PopoverContent>
          </Popover>
        ) : (
          <p className="text-xs text-muted-foreground">
            {shown?.name ?? "Not published"}
          </p>
        )
      }
    >
      {settings.length === 0 ? (
        <p className="border-t px-5 py-10 text-center text-sm text-muted-foreground">
          This step has nothing to set.
        </p>
      ) : (
        <dl className="border-t px-5 py-1 text-sm">
          {settings.map(({ title, value, isCode }) => (
            <div
              key={title}
              className="grid gap-x-4 gap-y-1 border-b border-border/70 py-3 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]"
            >
              <dt className="text-muted-foreground">{title}</dt>
              <dd className={cn("min-w-0", isCode && "font-mono text-xs")}>
                {value.split("\n").length > LINES_SHOWN || isCode ? (
                  <LongText label={title} whole={value}>
                    {value.split("\n").join(" ⏎ ")}
                  </LongText>
                ) : (
                  <Lines title={title} value={value} />
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </Section>
  );
}

/** More lines than this stand in the popup of the first one. */
const LINES_SHOWN = 6;

function Lines({ title, value }: { title: string; value: string }) {
  return value.split("\n").map((line, index) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: the lines never move
    <LongText key={index} label={title} whole={value}>
      {line || "\u00a0"}
    </LongText>
  ));
}
