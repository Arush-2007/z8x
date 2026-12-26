import type { WorkflowScope } from "@z8x/adapters/postgres";
import { Suspense } from "react";
import { readTotals } from "../dashboard/totals";

/** What a closed workflow did, beside its button. A phone has no room for it. */
export function ClosedNumbers(scope: WorkflowScope) {
  return (
    <div className="mr-2 hidden shrink-0 md:block">
      <Suspense>
        <Numbers {...scope} />
      </Suspense>
    </div>
  );
}

async function Numbers(scope: WorkflowScope) {
  return (
    <dl className="flex divide-x">
      {(await readTotals(scope)).map(({ number, words }) => (
        <div key={words} className="flex flex-col-reverse px-4">
          <dt className="text-xs text-muted-foreground">{words}</dt>
          <dd className="text-sm font-semibold tabular-nums">{number}</dd>
        </div>
      ))}
    </dl>
  );
}
