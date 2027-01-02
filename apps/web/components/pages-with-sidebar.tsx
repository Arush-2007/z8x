"use client";

import { usePathname } from "next/navigation";
import { type ReactNode, useState } from "react";
import { SidebarProvider } from "./ui/sidebar";

const EDITOR = /^\/workflows\/(?!spreadsheets$)[^/]+$/;
/** Of the page in the address, whether it is the editor of a workflow. */
export const isEditorPath = (path: string) => EDITOR.test(path);

/**
 * Keeps whether the side bar is open. Beside the editor it has only its icons,
 * because the canvas needs the room, and the next page finds it as it was.
 */
export function PagesWithSidebar({ children }: { children: ReactNode }) {
  const isEditor = isEditorPath(usePathname());
  const [isOpen, setIsOpen] = useState(true);
  return (
    <SidebarProvider
      open={isOpen && !isEditor}
      onOpenChange={(next) => !isEditor && setIsOpen(next)}
      className={isEditor ? "editor-colours editor-rail" : undefined}
      style={
        isEditor
          ? ({ "--sidebar-width-icon": "3.5rem" } as React.CSSProperties)
          : undefined
      }
    >
      {children}
    </SidebarProvider>
  );
}
