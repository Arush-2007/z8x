"use client";

import type { ComponentProps, CSSProperties } from "react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "./sheet";

/** The sidebar on a phone. It is loaded when it is first opened. */
export function SidebarSheet({
  side,
  width,
  children,
  ...props
}: ComponentProps<typeof Sheet> & { side: "left" | "right"; width: string }) {
  return (
    <Sheet {...props}>
      <SheetContent
        data-sidebar="sidebar"
        data-slot="sidebar"
        data-mobile="true"
        className="bg-sidebar text-sidebar-foreground w-(--sidebar-width) p-0 [&>button]:hidden"
        style={{ "--sidebar-width": width } as CSSProperties}
        side={side}
      >
        <SheetHeader className="sr-only">
          <SheetTitle>Sidebar</SheetTitle>
          <SheetDescription>Displays the mobile sidebar.</SheetDescription>
        </SheetHeader>
        <div className="flex h-full w-full flex-col">{children}</div>
      </SheetContent>
    </Sheet>
  );
}
