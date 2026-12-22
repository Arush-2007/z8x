import { nodes } from "@z8x/nodes";
import { icons } from "lucide-react";

/**
 * The icon of a node. Only for the server: it knows every icon there is, and the
 * browser gets only the drawing.
 */
export function NodeIcon({ type, version }: { type: string; version: number }) {
  const icon = nodes.find(type, version)?.icon;
  if (!icon) return null;
  if (icon.endsWith(".svg")) {
    return (
      // biome-ignore lint/performance/noImgElement: a small drawing of our own
      <img
        src={`/logos/${icon}`}
        alt=""
        className="size-4 shrink-0 rounded-sm object-contain"
      />
    );
  }
  const name = icon.replace(/(^|-)([a-z0-9])/g, (_, _dash, letter: string) =>
    letter.toUpperCase(),
  );
  const Icon = icons[name as keyof typeof icons];
  return Icon ? <Icon className="size-4 shrink-0" /> : null;
}
