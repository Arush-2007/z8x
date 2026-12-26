"use client";

import { type ReactNode, useState } from "react";
import { Input } from "../components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "../components/ui/popover";

/** Finds one of many branches by its name. */
export function FindBranch({
  branches,
  onChoose,
  children,
}: {
  branches: { id: string; name: string; count: string }[];
  onChoose: (id: string) => void;
  /** The button. */
  children: ReactNode;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const wanted = typed.trim().toLowerCase();
  const found = branches.filter(({ name }) =>
    name.toLowerCase().includes(wanted),
  );
  return (
    <Popover
      open={isOpen}
      onOpenChange={(open) => {
        setIsOpen(open);
        setTyped("");
      }}
    >
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-2">
        <Input
          type="search"
          aria-label="Find a path"
          placeholder="Find a path"
          autoFocus
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
        <ul className="themed-scrollbar mt-2 max-h-64 overflow-y-auto">
          {found.map(({ id, name, count }) => (
            <li key={id}>
              <button
                type="button"
                className="flex w-full items-baseline justify-between gap-3 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent"
                onClick={() => {
                  onChoose(id);
                  setIsOpen(false);
                }}
              >
                <span className="min-w-0 break-words">{name}</span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {count}
                </span>
              </button>
            </li>
          ))}
          {found.length === 0 && (
            <li className="px-2 py-3 text-center text-sm text-muted-foreground">
              No path fits “{typed.trim()}”.
            </li>
          )}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
