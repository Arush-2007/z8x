"use client";

import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react";
import { useTheme } from "next-themes";
import { AnchoredMenu } from "./ui/anchored-menu";
import { DropdownMenuItem } from "./ui/dropdown-menu";
import type { MenuProps } from "./use-menu";

export function ThemeMenu(props: MenuProps) {
  const { setTheme } = useTheme();
  return (
    <AnchoredMenu {...props} label="Theme" align="end">
      <DropdownMenuItem onClick={() => setTheme("light")}>
        <SunIcon className="mr-2 size-4" />
        Light
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => setTheme("dark")}>
        <MoonIcon className="mr-2 size-4" />
        Dark
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => setTheme("system")}>
        <MonitorIcon className="mr-2 size-4" />
        System
      </DropdownMenuItem>
    </AnchoredMenu>
  );
}
