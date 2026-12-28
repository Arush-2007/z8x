import { PlusIcon } from "lucide-react";
import type { ReactNode, Ref } from "react";
import { Badge } from "../../../components/ui/badge";
import { Button } from "../../../components/ui/button";

/** The title of a list with the number of its items, and what adds another one. */
export function ListHeader({
  title,
  count,
  note,
  children,
}: {
  title: string | undefined;
  count: number;
  note?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex min-h-8 items-center justify-between gap-3">
      <div className="space-y-1">
        <p className="flex items-center gap-2 font-medium text-sm">
          {title}
          {count > 0 ? <Badge variant="secondary">{count}</Badge> : null}
        </p>
        {note && count > 0 ? (
          <p className="text-muted-foreground text-xs">{note}</p>
        ) : null}
      </div>
      {children}
    </div>
  );
}

/** In the place of a list without items. */
export function EmptyList({
  title,
  text,
  picture,
  children,
}: {
  title: string;
  text: string;
  picture: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-lg border px-6 py-7 text-center">
      <div className="mb-1">{picture}</div>
      <p className="font-medium">{title}</p>
      <p className="text-muted-foreground text-sm">{text}</p>
      <div className="mt-1">{children}</div>
    </div>
  );
}

export const AddButton = ({
  itemName,
  isOff = false,
  onClick,
  ref,
}: {
  itemName: string;
  isOff?: boolean;
  onClick: () => void;
  ref?: Ref<HTMLButtonElement>;
}) => (
  <Button
    ref={ref}
    type="button"
    variant="outline"
    size="sm"
    disabled={isOff}
    onClick={onClick}
  >
    <PlusIcon className="size-4" />
    Add {itemName}
  </Button>
);
