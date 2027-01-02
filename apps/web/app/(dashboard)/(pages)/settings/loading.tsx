import { Card } from "../../../../components/ui/card";
import { Skeleton } from "../../../../components/ui/skeleton";

const CARDS = ["a", "b", "c"];

export default function Loading() {
  return (
    <div
      role="status"
      aria-label="Loading"
      className="mx-auto max-w-3xl space-y-6"
    >
      {CARDS.map((card) => (
        <Card key={card} className="gap-0 rounded-3xl border-border/70 p-6">
          <div className="flex items-center gap-2">
            <Skeleton className="size-9 rounded-xl" />
            <Skeleton className="h-6 w-36" />
          </div>
          <Skeleton className="mt-3 h-5 w-96 max-w-full" />
          <Skeleton className="mt-8 h-10 w-full" />
        </Card>
      ))}
    </div>
  );
}
