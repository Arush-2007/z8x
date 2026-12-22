import { brand } from "../brand";
import { cn } from "../lib/utils";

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

/**
 * The product's own logo, in the colour of the text around it, so that one file
 * serves both themes. The link around it says the name to screen readers.
 */
export function BrandLogo({
  shape,
  height,
  className,
}: {
  shape: "logo" | "mark";
  height: number;
  className?: string;
}) {
  const { src, ...size } = brand[shape];
  return (
    <span
      aria-hidden="true"
      style={{
        height,
        width: (height * size.width) / size.height,
        mask: `url(${src}) center / contain no-repeat`,
      }}
      className={cn(
        "inline-block shrink-0 bg-current forced-color-adjust-none",
        className,
      )}
    />
  );
}
