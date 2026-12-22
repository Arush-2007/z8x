"use client";

import type { ComponentProps, ReactNode } from "react";
import type { MenuProps } from "../use-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "./dropdown-menu";

/** Lies over the button, so that the menu opens beside it. */
const Anchor = (props: ComponentProps<"span">) => (
  <span
    {...props}
    aria-hidden
    className="pointer-events-none absolute inset-0"
  />
);

/** The menu of `useMenu`. Its button is drawn already and stays as it is. */
export function AnchoredMenu({
  open,
  onClose,
  button,
  label,
  children,
  ...content
}: MenuProps & {
  label: string;
  children: ReactNode;
} & Pick<
    ComponentProps<typeof DropdownMenuContent>,
    "align" | "side" | "className"
  >) {
  return (
    <DropdownMenu open={open} onOpenChange={(next) => next || onClose()}>
      <DropdownMenuTrigger asChild>
        <Anchor />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        {...content}
        aria-labelledby={undefined}
        aria-label={label}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          button?.focus();
        }}
      >
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
