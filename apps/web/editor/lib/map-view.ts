import { MIDDLE, NODE_SIZE } from "./canvas-metrics";

/** What the small map draws, as paths in its own pixels. */
export interface MapView {
  steps: string;
  lines: string;
  /** All of it, with a hole for what is seen on the canvas. */
  outside: string;
  /** The place on the canvas of the map's top left corner, and its scale. */
  left: number;
  top: number;
  scale: number;
}

interface Shown {
  nodes: {
    id: string;
    position: { x: number; y: number };
    measured?: { width?: number; height?: number };
  }[];
  edges: { source: string; target: string }[];
  /** How far the canvas is moved, and its zoom. */
  transform: [number, number, number];
  width: number;
  height: number;
}

/** Around everything, in pixels of the map. */
const MARGIN = 5;
/** A step is at least this large in the map, or nobody would see it. */
const SMALLEST = { width: 5, height: 4 };

/** Everything there is and what is seen of it, as large as it fits. */
export function mapOf(
  { nodes, edges, transform, width, height }: Shown,
  map: { width: number; height: number },
): MapView {
  const [x, y, zoom] = transform;
  const seen = {
    left: -x / zoom,
    top: -y / zoom,
    right: (width - x) / zoom,
    bottom: (height - y) / zoom,
  };
  const all = { ...seen };
  const boxes = nodes.map(({ position, measured }) => {
    const box = {
      left: position.x,
      top: position.y,
      right: position.x + (measured?.width ?? NODE_SIZE),
      bottom: position.y + (measured?.height ?? NODE_SIZE),
    };
    all.left = Math.min(all.left, box.left);
    all.top = Math.min(all.top, box.top);
    all.right = Math.max(all.right, box.right);
    all.bottom = Math.max(all.bottom, box.bottom);
    return box;
  });
  const scale = Math.min(
    (map.width - MARGIN * 2) / (all.right - all.left || 1),
    (map.height - MARGIN * 2) / (all.bottom - all.top || 1),
  );
  const left = (all.left + all.right) / 2 - map.width / 2 / scale;
  const top = (all.top + all.bottom) / 2 - map.height / 2 / scale;
  const toX = (value: number) => round((value - left) * scale);
  const toY = (value: number) => round((value - top) * scale);

  const places = new Map<string, string>();
  const steps = boxes.map((box, index) => {
    const wide = Math.max(SMALLEST.width, (box.right - box.left) * scale * 0.9);
    const high = Math.max(
      SMALLEST.height,
      (box.bottom - box.top) * scale * 0.72,
    );
    const middle = toX((box.left + box.right) / 2);
    const centre = toY((box.top + box.bottom) / 2);
    places.set(
      nodes[index]?.id ?? "",
      `${toX(box.left + MIDDLE)} ${toY(box.top + MIDDLE)}`,
    );
    return `M${round(middle - wide / 2)} ${round(centre - high / 2)}h${round(wide)}v${round(high)}h${round(-wide)}z`;
  });
  const lines = edges.flatMap(({ source, target }) => {
    const from = places.get(source);
    const to = places.get(target);
    return from && to ? [`M${from}L${to}`] : [];
  });
  return {
    steps: steps.join(""),
    lines: lines.join(""),
    outside: `M0 0h${map.width}v${map.height}h${-map.width}zM${toX(seen.left)} ${toY(seen.top)}H${toX(seen.right)}V${toY(seen.bottom)}H${toX(seen.left)}z`,
    left,
    top,
    scale,
  };
}

const round = (value: number) => Math.round(value * 10) / 10;
