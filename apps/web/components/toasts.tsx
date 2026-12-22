"use client";

import { type ComponentType, useEffect, useState } from "react";
import { drawToastsWith } from "./toast";

/** The place for pop-up messages, empty until the first one. */
export function Toasts() {
  const [Toaster, setToaster] = useState<ComponentType>();
  useEffect(() => {
    drawToastsWith(() => {
      import("./ui/sonner").then(
        (loaded) => setToaster(() => loaded.Toaster),
        () => {},
      );
    });
  }, []);
  return Toaster ? <Toaster /> : null;
}
