import {
  CircleCheckIcon,
  CircleXIcon,
  InfoIcon,
  LockIcon,
  PauseCircleIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react";
import type { ReactNode } from "react";

const icons = {
  warning: <TriangleAlertIcon />,
  info: <InfoIcon />,
  locked: <LockIcon />,
  paused: <PauseCircleIcon />,
  failed: <CircleXIcon />,
  done: <CircleCheckIcon />,
  running: <span className="step-ring" />,
};

export interface NoticeText {
  title: string;
  text: ReactNode;
  action?: ReactNode;
}

/** A message at the top of the canvas. */
export const NoticeBox = ({
  look,
  title,
  text,
  action,
  onClose,
}: NoticeText & {
  /** Its icon and its colours. */
  look: keyof typeof icons;
  onClose?: () => void;
}) => (
  <div role="status" className="notice-box" data-look={look}>
    <span aria-hidden className="notice-icon">
      {icons[look]}
    </span>
    <div className="notice-text">
      <p>{title}</p>
      {text && <p>{text}</p>}
      {look === "running" && <span aria-hidden className="notice-progress" />}
    </div>
    {action && <div className="notice-action">{action}</div>}
    {onClose && (
      <button
        type="button"
        className="bar-button"
        aria-label="Close"
        title="Close"
        onClick={onClose}
      >
        <XIcon />
      </button>
    )}
  </div>
);
