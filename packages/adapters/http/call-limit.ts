import { nameOfApp } from "@z8x/core/connections";
import type { Connection } from "@z8x/core/contracts";
import { limits } from "@z8x/core/limits";
import { BusyError } from "@z8x/core/node-format";

const MINUTE = 60_000;

/**
 * Counts the calls of each connected account over the last minute. The counts
 * are in memory, because there is one worker for now.
 */
export function callLimit(now: () => number = Date.now) {
  const callsOf = new Map<string, number[]>();

  /** Counts one call, or throws a `BusyError` when the account has no room. */
  return ({ id, app }: Connection) => {
    const time = now();
    for (const [connectionId, times] of callsOf) {
      const recent = times.filter((called) => called > time - MINUTE);
      if (recent.length > 0) callsOf.set(connectionId, recent);
      else callsOf.delete(connectionId);
    }

    const perMinute = limits.callsPerMinutePerConnection;
    const allowed = isListed(app, perMinute) ? perMinute[app] : perMinute.other;
    const calls = callsOf.get(id) ?? [];
    const [oldest] = calls;
    if (oldest !== undefined && calls.length >= allowed) {
      throw new BusyError(
        `This ${nameOfApp(app)} account has reached its ${allowed} calls a minute`,
        oldest + MINUTE - time,
      );
    }
    callsOf.set(id, [...calls, time]);
  };
}

function isListed<List extends object>(
  key: PropertyKey,
  list: List,
): key is keyof List {
  return Object.hasOwn(list, key);
}
