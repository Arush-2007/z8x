import { type KeyboardEvent, useRef, useState } from "react";
import type { Later } from "./later";

/** What a menu that is loaded later gets from its button. */
export interface MenuProps {
  open: boolean;
  onClose: () => void;
  /** The button, which gets the focus back. */
  button: HTMLElement | null;
}

/**
 * Joins a button to a menu that is loaded when the pointer or the focus first
 * reaches the button. Draw both in the same element with `relative`.
 */
export function useMenu<Props extends MenuProps>(Menu: Later<Props>) {
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [wasOpened, setWasOpened] = useState(false);
  const show = () => {
    setOpen(true);
    setWasOpened(true);
  };
  return {
    buttonProps: {
      ref: button,
      "aria-haspopup": "menu",
      "aria-expanded": open,
      "data-state": open ? "open" : "closed",
      onPointerEnter: Menu.preload,
      onFocus: Menu.preload,
      onClick: show,
      onKeyDown: (event: KeyboardEvent) => {
        if (event.key !== "ArrowDown") return;
        event.preventDefault();
        show();
      },
    } as const,
    /** Null until the menu is opened for the first time. */
    menuProps: wasOpened
      ? {
          open,
          onClose: () => setOpen(false),
          onFailed: () => setOpen(false),
          button: button.current,
        }
      : null,
  };
}
