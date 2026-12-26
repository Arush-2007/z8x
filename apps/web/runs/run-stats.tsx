import type { RunStats } from "@z8x/adapters/postgres";
import { LongText } from "../components/long-text";
import { Card, CardContent } from "../components/ui/card";
import { formatDuration } from "./format-duration";

/** The numbers above the list. Nothing before the first run. */
export function RunStatsView({
  stats,
  days,
}: {
  stats: RunStats;
  days: number;
}) {
  const { total, succeeded, doneWithErrors, failed, failing } = stats;
  if (total === 0) return null;
  const ended = succeeded + doneWithErrors + failed;
  const counts = [
    `${succeeded} ok`,
    ...(doneWithErrors > 0 ? [`${doneWithErrors} with errors`] : []),
    `${failed} failed`,
  ];
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label={`Runs (${days}d)`} value={String(total)} />
        <Stat
          label="Success rate"
          value={ended > 0 ? `${Math.floor((succeeded / ended) * 100)}%` : "—"}
          hint={counts.join(" · ")}
        />
        <Stat
          label="Avg duration"
          value={formatDuration(stats.averageMs)}
          hint="successful runs"
        />
        <Stat label="Running" value={String(stats.running)} />
      </div>
      {failing.length > 0 && (
        <Card className="shadow-none">
          <CardContent className="p-4">
            <p className="text-xs font-medium text-muted-foreground">
              Top failing nodes ({days}d)
            </p>
            <ul className="mt-2 space-y-1">
              {failing.map(({ stepName, workflowName, runs }, at) => (
                <li
                  // biome-ignore lint/suspicious/noArrayIndexKey: two workflows may have the same names
                  key={at}
                  className="flex items-center justify-between gap-2 text-sm"
                >
                  <LongText label="Node and workflow">
                    {stepName}{" "}
                    <span className="text-xs text-muted-foreground">
                      {workflowName}
                    </span>
                  </LongText>
                  <span className="tabular-nums text-muted-foreground">
                    {runs}
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function Stat({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <Card className="shadow-none">
      <CardContent className="p-4">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
        {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}
