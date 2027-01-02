"use client";

import { type RefObject, useEffect, useRef, useState } from "react";
import { usePanel } from "../panel-context";
import { missingScopes } from "../use-account";
import { type GoogleFile, pickFile } from "./picker";
import { GoogleProblem } from "./problem";
import { loadOAuth, loadPicker } from "./scripts";
import { tokenFor } from "./token";

const nothing = () => {};
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Tells whether nobody waits for an answer any more. */
export type IsLate = () => boolean;

/**
 * What every field for a file at Google needs: choosing one in Google's window,
 * and reading with the saved login what it is like now. It does one thing at a
 * time.
 *
 * @param kind what people call such a file, such as “form”
 * @param readingRef holds the last look until it has ended, for who has to wait
 * @param readAgain looks again, once the panel opens or has another account
 */
export function useGoogleFile(
  kind: GoogleFile,
  readingRef: RefObject<Promise<void> | null>,
  readAgain: () => void,
) {
  const { account } = usePanel();
  const [doing, setDoing] = useState<"reading" | "choosing" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** Counts what was asked for. An answer to something older comes too late. */
  const asked = useRef(0);
  /** Closes Google's window when somebody leaves the panel, such as by going back. */
  const left = useRef(new AbortController());
  useEffect(() => {
    left.current = new AbortController();
    return () => {
      asked.current++;
      left.current.abort();
    };
  }, []);

  const answer = account?.answer;
  const browser = answer && "login" in answer ? answer.login.browser : null;
  const canChoose = browser !== null;
  useEffect(() => {
    if (!canChoose) return;
    // Google's window has to open right after the click. If this fails, the click
    // tries it again and says so.
    Promise.all([loadOAuth(), loadPicker()]).catch(nothing);
  }, [canChoose]);

  const latest = useRef(readAgain);
  useEffect(() => {
    latest.current = readAgain;
  });
  const chosen = account?.chosen;
  const works =
    chosen &&
    !chosen.isRefused &&
    missingScopes(account.need, chosen).length === 0;
  const readsWith = works ? chosen.id : null;
  // Somebody may have changed the file since the step was saved.
  useEffect(() => {
    if (readsWith === null) return;
    const timer = setTimeout(() => latest.current());
    return () => clearTimeout(timer);
  }, [readsWith]);

  const start = async (
    what: "reading" | "choosing",
    work: (isLate: IsLate) => Promise<void>,
  ) => {
    const mine = ++asked.current;
    const isLate = () => asked.current !== mine;
    setProblem(null);
    setDoing(what);
    try {
      await work(isLate);
    } catch (error) {
      if (!(error instanceof GoogleProblem)) console.error(error);
      if (!isLate()) {
        setProblem(
          error instanceof GoogleProblem
            ? error.message
            : "That did not work. Try again.",
        );
      }
    } finally {
      if (!isLate()) setDoing(null);
    }
  };

  /** Keeps the look for who has to wait, and starts it after a while. */
  const look = (
    readNow: () => Promise<void>,
    isLate: IsLate,
    afterMs = 0,
  ): Promise<void> => {
    const done =
      afterMs === 0
        ? readNow()
        : pause(afterMs).then(() => (isLate() ? undefined : readNow()));
    const ended = done.then(nothing, nothing).then(() => {
      if (readingRef.current === ended) readingRef.current = null;
    });
    readingRef.current = ended;
    return done;
  };

  /** Null when somebody closes one of Google's windows. */
  const pick = async (isLate: IsLate) => {
    if (!browser) {
      throw new GoogleProblem(
        `Choosing a ${kind} is not set up on this platform yet.`,
      );
    }
    const token = await tokenFor({
      clientId: browser.clientId,
      scopes: account?.need.scopes ?? [],
      email: account?.chosen?.accountName ?? null,
    });
    if (token === null || isLate()) return null;
    return pickFile(kind, browser, token, left.current.signal);
  };

  /**
   * Opens Google's window. The click may have come before a look had an answer,
   * which then came too late, so `readCutOff` looks again when no file was chosen.
   */
  const choose = (
    readCutOff: (isLate: IsLate) => Promise<void>,
    use: (file: { id: string; name: string }, isLate: IsLate) => Promise<void>,
  ) =>
    start("choosing", async (isLate) => {
      let file: Awaited<ReturnType<typeof pick>>;
      try {
        file = await pick(isLate);
      } catch (error) {
        // The person hears what went wrong with their click.
        if (!isLate()) await readCutOff(isLate).catch(nothing);
        throw error;
      }
      if (isLate()) return;
      await (file ? use(file, isLate) : readCutOff(isLate));
    });

  return {
    connectionId: account?.connectionId ?? "",
    isReading: doing !== null,
    isLooking: doing === "reading",
    isChoosing: doing === "choosing",
    problem,
    start,
    look,
    choose,
    /** What the worker said. The login may have been refused. */
    failWith(problem: string): never {
      account?.readAgain();
      throw new GoogleProblem(problem);
    },
  };
}
