import { ChartColumnIcon } from "lucide-react";
import Link from "next/link";
import { Button } from "../components/ui/button";

export function DashboardButton({
  workflowId,
  of,
  className,
  nameClassName,
}: {
  workflowId: string;
  /** The name of the workflow, where there is a button for several. */
  of?: string;
  className?: string;
  /** Hides its name where there is little room. */
  nameClassName?: string;
}) {
  return (
    <Button asChild variant="outline" size="sm" className={className}>
      <Link
        href={`/workflows/${workflowId}/dashboard`}
        aria-label={of ? `Dashboard of ${of}` : "Dashboard"}
        title="Dashboard"
      >
        <ChartColumnIcon className="size-4" />
        <span className={nameClassName}>Dashboard</span>
      </Link>
    </Button>
  );
}
