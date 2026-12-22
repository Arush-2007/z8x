"use client";

import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
import { later } from "./later";
import { Button } from "./ui/button";
import { useMenu } from "./use-menu";

const ThemeMenu = later(() =>
  import("./theme-menu").then((loaded) => loaded.ThemeMenu),
);

export function ThemeToggle() {
  const { theme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const { buttonProps, menuProps } = useMenu(ThemeMenu);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    return (
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="size-10 rounded-full border-border/80 bg-card"
        aria-label="Theme"
        disabled
      >
        <SunIcon className="size-4" />
      </Button>
    );
  }

  return (
    <div className="relative">
      <Button
        {...buttonProps}
        type="button"
        variant="outline"
        size="icon"
        className="size-10 rounded-full border-border/80 bg-card"
        aria-label="Toggle theme"
      >
        {theme === "dark" ? (
          <MoonIcon className="size-4" />
        ) : theme === "light" ? (
          <SunIcon className="size-4" />
        ) : (
          <MonitorIcon className="size-4" />
        )}
      </Button>
      {menuProps && <ThemeMenu {...menuProps} />}
    </div>
  );
}
