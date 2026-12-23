import { nameOfApp } from "@z8x/core/connections";
import type { Connection } from "@z8x/core/contracts";
import { limitOf, limits } from "@z8x/core/limits";
import { BusyError } from "@z8x/core/node-format";

const MINUTE = 60_000;

/** One of the counts that a call must have room in. */
interface Count {
  key: string;
  allowed: number;
  /** What a person reads when it is full. */
  isFull: string;
}

/**
 * Counts the calls of each connected account over the last minute, and those of
 * all accounts of an app that limits them together. The counts are in memory,
 * because there is one worker for now. They move to Postgres before a second one
 * is added.
 */
export function callLimit(now: () => number = Date.now) {
  const callsOf = new Map<string, number[]>();

  /** Counts one call, or throws a `BusyError` when there is no room for it. */
  return (
    { id, app }: Connection,
    { isRead = false, isCheck = false } = {},
  ) => {
    const time = now();
    for (const [key, times] of callsOf) {
      const recent = times.filter((called) => called > time - MINUTE);
      if (recent.length > 0) callsOf.set(key, recent);
      else callsOf.delete(key);
    }

    const counts = countsFor(id, app, isRead, isCheck);
    for (const { key, allowed, isFull } of counts) {
      const calls = callsOf.get(key) ?? [];
      const [oldest] = calls;
      if (oldest !== undefined && calls.length >= allowed) {
        throw new BusyError(isFull, oldest + MINUTE - time);
      }
    }
    // Only now, so a call that is refused takes no room anywhere.
    for (const { key } of counts) {
      callsOf.set(key, [...(callsOf.get(key) ?? []), time]);
    }
  };
}

function countsFor(
  id: string,
  app: string,
  isRead: boolean,
  isCheck: boolean,
): Count[] {
  const name = nameOfApp(app);
  const perApp = limits.callsPerMinutePerApp;
  const isLimitedTogether = isListed(app, perApp);
  const kind = !isLimitedTogether ? "calls" : isRead ? "reads" : "writes";

  const perAccount = limitOf(limits.callsPerMinutePerConnection, app);
  const counts: Count[] = [
    {
      key: `${kind} of account ${id}`,
      allowed: perAccount,
      isFull: `This ${name} account has reached its ${perAccount} ${kind} a minute`,
    },
  ];
  if (isCheck) {
    const allowed = limitOf(limits.checkCallsPerMinutePerConnection, app);
    counts.push({
      key: `checks of account ${id}`,
      allowed,
      isFull: `The triggers of this ${name} account have reached their ${allowed} calls a minute`,
    });
  }
  if (isLimitedTogether) {
    counts.push({
      key: `${kind} of app ${app}`,
      allowed: perApp[app],
      isFull: `z8x has reached the ${perApp[app]} ${kind} a minute that ${name} allows it`,
    });
  }
  return counts;
}

function isListed<List extends object>(
  key: PropertyKey,
  list: List,
): key is keyof List {
  return Object.hasOwn(list, key);
}
