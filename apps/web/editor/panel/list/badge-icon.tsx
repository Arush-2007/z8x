import type { BadgeIcon as Name } from "@z8x/core/node-format";
import {
  CalendarDaysIcon,
  CaseSensitiveIcon,
  HashIcon,
  IndianRupeeIcon,
  LinkIcon,
  type LucideIcon,
  MailIcon,
  PhoneIcon,
  TypeIcon,
} from "lucide-react";
import { cn } from "../../../lib/utils";

/** The ones that a node can name. A new one that is missing here does not compile. */
const ICONS: Record<Name, LucideIcon> = {
  "calendar-days": CalendarDaysIcon,
  "case-sensitive": CaseSensitiveIcon,
  hash: HashIcon,
  "indian-rupee": IndianRupeeIcon,
  link: LinkIcon,
  mail: MailIcon,
  phone: PhoneIcon,
  type: TypeIcon,
};

/** A small picture on a blue square. */
export function BadgeIcon({
  name = "type",
  isLarge = false,
}: {
  name?: Name;
  isLarge?: boolean;
}) {
  const Icon = ICONS[name];
  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary",
        isLarge ? "h-12 w-13" : "h-9 w-9",
      )}
    >
      <Icon className={isLarge ? "size-6" : "size-4.5"} />
    </span>
  );
}
