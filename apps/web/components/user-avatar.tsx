import { cn } from "../lib/utils";

export function UserAvatar({
  name,
  email,
  image,
  className,
}: {
  name: string;
  email: string;
  image: string | null;
  /** Its size and the size of its letters, when they are not the usual ones. */
  className?: string;
}) {
  return (
    <span
      className={cn(
        "relative flex size-8 shrink-0 overflow-hidden rounded-full text-xs",
        className,
      )}
    >
      <span className="flex size-full items-center justify-center rounded-full bg-primary/10 font-semibold text-primary">
        {initials(name || email)}
      </span>
      {/* It covers the letters. A picture that cannot be loaded draws nothing. */}
      {image && (
        // biome-ignore lint/performance/noImgElement: it is tiny, and comes from the person’s sign-in
        <img
          src={image}
          alt=""
          className="absolute inset-0 aspect-square size-full"
        />
      )}
    </span>
  );
}

/** “Ada Lovelace” gives AL, and “ada@example.com” gives AD. */
function initials(name: string): string {
  const words = name.trim().split(/\s+/);
  const first = words[0] ?? "";
  const last = words.length > 1 ? words.at(-1) : undefined;
  return (last ? `${first[0]}${last[0]}` : first.slice(0, 2)).toUpperCase();
}
