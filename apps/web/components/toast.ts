type Sonner = typeof import("sonner");
type Kind = "success" | "warning" | "error" | "info";

interface ToastOptions {
  id?: string;
  duration?: number;
  /** A button in the message. */
  action?: { label: string; onClick: () => void };
}

let sonner: Promise<Sonner["toast"]> | undefined;
let draw: (() => void) | undefined;
let isSent = false;

/** `<Toasts />` tells how to draw the messages. One may have come before it. */
export function drawToastsWith(drawIt: () => void) {
  draw = drawIt;
  if (isSent) draw();
}

const send =
  (kind: Kind) =>
  (text: string, options?: ToastOptions): void => {
    isSent = true;
    draw?.();
    // A message that comes before the drawing part is there waits for it.
    sonner ??= import("sonner").then(({ toast }) => toast);
    sonner.then(
      (toast) => toast[kind](text, options),
      () => {
        // Without a connection. The next message tries again.
        sonner = undefined;
      },
    );
  };

/** Pop-up messages. The code that shows them is loaded with the first one. */
export const toast = {
  success: send("success"),
  warning: send("warning"),
  error: send("error"),
  info: send("info"),
  /** Takes a message away, if it is still there. */
  dismiss(id: string) {
    void sonner?.then(
      (toast) => toast.dismiss(id),
      () => {},
    );
  },
};
