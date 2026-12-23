import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../components/ui/card";

export const CARD = "rounded-3xl border border-primary/20 bg-card/90 shadow-sm";

/** One part of the Settings and Profile pages. */
export function SectionCard({
  icon: Icon,
  title,
  description,
  action,
  className,
  children,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  /** Stands on the right of the title. */
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Card className={CARD}>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-2">
            <CardTitle className="flex items-center gap-2 text-lg">
              <span className="flex size-9 items-center justify-center rounded-xl bg-primary/10">
                <Icon className="size-5 text-primary" />
              </span>
              <h2>{title}</h2>
            </CardTitle>
            <CardDescription>{description}</CardDescription>
          </div>
          {action}
        </div>
      </CardHeader>
      <CardContent className={className}>{children}</CardContent>
    </Card>
  );
}
