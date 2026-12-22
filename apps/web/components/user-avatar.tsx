"use client";

import { Avatar, AvatarFallback, AvatarImage } from "./ui/avatar";

export function UserAvatar({
  name,
  email,
  image,
}: {
  name: string;
  email: string;
  image: string | null;
}) {
  return (
    <Avatar className="size-8">
      {image && <AvatarImage src={image} alt="" />}
      <AvatarFallback className="bg-primary/10 text-xs font-semibold text-primary">
        {initials(name || email)}
      </AvatarFallback>
    </Avatar>
  );
}

/** “Ada Lovelace” gives AL, and “ada@example.com” gives AD. */
function initials(name: string): string {
  const words = name.trim().split(/\s+/);
  const first = words[0] ?? "";
  const last = words.length > 1 ? words.at(-1) : undefined;
  return (last ? `${first[0]}${last[0]}` : first.slice(0, 2)).toUpperCase();
}
