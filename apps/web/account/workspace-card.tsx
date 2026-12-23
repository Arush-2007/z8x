"use client";

import { ChevronDownIcon, LayoutGridIcon } from "lucide-react";
import { type FormEvent, useId } from "react";
import { toast } from "../components/toast";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { useChange } from "../lib/use-change";
import { saveWorkspaceAction } from "./actions";
import { LONGEST_NAME } from "./names";
import { SectionCard } from "./section-card";

export function WorkspaceCard({
  name,
  timeZone,
  timeZones,
}: {
  name: string;
  timeZone: string;
  timeZones: string[];
}) {
  const { isPending, run } = useChange();
  const nameId = useId();
  const zoneId = useId();

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    run(
      () =>
        saveWorkspaceAction(
          String(form.get("name")),
          String(form.get("timeZone")),
        ),
      () => toast.success("Settings saved"),
    );
  };

  return (
    <SectionCard
      icon={LayoutGridIcon}
      title="Workspace"
      description="The name of your workspace, and the clock your schedules follow."
    >
      <form onSubmit={submit} className="space-y-5">
        <div className="grid gap-2">
          <Label htmlFor={nameId}>Name</Label>
          <Input
            id={nameId}
            name="name"
            defaultValue={name}
            maxLength={LONGEST_NAME}
            required
            autoComplete="off"
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor={zoneId}>Time zone</Label>
          {/* The browser's own list, because there are over 400 to choose from. */}
          <div className="relative">
            <select
              id={zoneId}
              name="timeZone"
              defaultValue={timeZone}
              aria-describedby={`${zoneId}-help`}
              className="h-10 w-full appearance-none rounded-xl border border-input bg-background px-3 pr-9 text-sm shadow-xs outline-none transition-[color,box-shadow] duration-200 hover:shadow-sm focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              {timeZones.map((zone) => (
                <option key={zone} value={zone}>
                  {zone.replaceAll("_", " ")}
                </option>
              ))}
            </select>
            <ChevronDownIcon className="pointer-events-none absolute top-3 right-3 size-4 opacity-50" />
          </div>
          <p id={`${zoneId}-help`} className="text-sm text-muted-foreground">
            Changing it also moves every schedule that has no time zone of its
            own.
          </p>
        </div>
        <div className="flex justify-end pt-1">
          <Button type="submit" disabled={isPending}>
            {isPending ? "Saving…" : "Save settings"}
          </Button>
        </div>
      </form>
    </SectionCard>
  );
}
