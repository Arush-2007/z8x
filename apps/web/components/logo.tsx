/**
 * A small drawing from `public/logos`. Next.js's own `Image` would add 5 kB of
 * JavaScript to every page, to make pictures smaller that are tiny already.
 */
export function Logo({ src, size }: { src: string; size: number }) {
  return (
    // biome-ignore lint/performance/noImgElement: see above
    <img src={src} alt="" width={size} height={size} className="shrink-0" />
  );
}
