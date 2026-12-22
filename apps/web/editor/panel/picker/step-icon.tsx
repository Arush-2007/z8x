import type { NodeDescription } from "@z8x/core/node-format";
import { DynamicIcon, type IconName } from "lucide-react/dynamic";

/** The icon of a node: a file in `public/logos`, or the name of a Lucide icon. */
export function StepIcon({ node: { icon } }: { node: NodeDescription }) {
  if (icon.endsWith(".svg")) {
    return (
      // biome-ignore lint/performance/noImgElement: a small file that needs no resizing
      <img
        src={`/logos/${icon}`}
        alt=""
        className="size-4 shrink-0 rounded-sm object-contain"
      />
    );
  }
  return <DynamicIcon name={icon as IconName} className="size-4 shrink-0" />;
}
