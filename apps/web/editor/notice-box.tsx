import type { ReactNode } from "react";

export interface NoticeText {
  title: string;
  text: string;
  action?: ReactNode;
}

/** A message at the top of the canvas. */
export const NoticeBox = ({ title, text, action }: NoticeText) => (
  <div
    role="status"
    className="flex max-w-xl items-center gap-4 rounded-xl border-2 border-primary bg-card px-4 py-2.5 text-sm shadow-sm max-sm:flex-col max-sm:items-start max-sm:gap-2"
  >
    <div>
      <p className="font-medium">{title}</p>
      <p className="text-xs text-muted-foreground">{text}</p>
    </div>
    {action}
  </div>
);
