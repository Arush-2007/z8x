import type { RunPlace } from "@z8x/adapters/postgres";

/** What was read of a run, ready to be sent to every browser that watches it. */
export interface LiveRun {
  runId: string;
  versionId: string;
  isOver: boolean;
  /** What a glance at the run would have given at the same moment. */
  glance: string;
  json: string;
}

/** How runs are read and watched. Tests use a source of their own. */
export interface LiveSource {
  /** Calls back with a run that saved something, or with null for any run. */
  listen(callback: (runId: string | null) => void): void;
  /**
   * Null for a run that is not there. `before` is the last answer for this place,
   * so that what never changes need not be read again.
   */
  read(place: RunPlace, before: LiveRun | null): Promise<LiveRun | null>;
  /**
   * A text for each place that is different after a change nobody is told about,
   * such as a worker that takes the run. Empty for a run that is not there.
   */
  glance(places: RunPlace[]): Promise<string[]>;
}

type Callback = (run: LiveRun | null) => void;

interface Watched {
  place: RunPlace;
  callbacks: Set<Callback>;
  /** Undefined before the first read. */
  last: LiveRun | null | undefined;
  readAt: number;
  isReading: boolean;
  timer: NodeJS.Timeout | undefined;
}

/**
 * Watches runs for every visitor of the web app together: one listener, one
 * glance a second at all of them, and at most one read a second of each, however
 * many people watch it.
 */
export class LiveRuns {
  private readonly watched = new Map<string, Watched>();
  private isListening = false;
  private isGlancing = false;
  private lastProblem = "";

  constructor(
    private readonly source: LiveSource,
    private readonly everyMs = 1_000,
  ) {}

  /**
   * Calls back at once or after the first read, and then whenever something is
   * different. Returns a function that ends it.
   */
  watch(place: RunPlace, callback: Callback): () => void {
    if (!this.isListening) {
      this.isListening = true;
      this.source.listen((runId) => this.changed(runId));
    }
    // The workspace is part of the key, so nobody shares what others may not see.
    const { workspaceId, runId = "", workflowId = "" } = place;
    const key = `${workspaceId} ${runId} ${workflowId}`;
    const watched: Watched = this.watched.get(key) ?? {
      place,
      callbacks: new Set(),
      last: undefined,
      readAt: 0,
      isReading: false,
      timer: undefined,
    };
    this.watched.set(key, watched);
    watched.callbacks.add(callback);
    if (watched.last === undefined) this.readSoon(watched);
    else callback(watched.last);
    if (!this.isGlancing) this.glanceSoon();

    return () => {
      watched.callbacks.delete(callback);
      if (watched.callbacks.size > 0) return;
      clearTimeout(watched.timer);
      if (this.watched.get(key) === watched) this.watched.delete(key);
    };
  }

  private changed(runId: string | null) {
    for (const watched of this.watched.values()) {
      if (runId === null || watched.last?.runId === runId) {
        this.readSoon(watched);
      }
    }
  }

  /** Does nothing if a read is on its way that has not begun. */
  private readSoon(watched: Watched) {
    if (watched.timer) return;
    const wait = watched.readAt + this.everyMs - Date.now();
    watched.timer = setTimeout(() => this.read(watched), Math.max(0, wait));
  }

  private async read(watched: Watched) {
    watched.timer = undefined;
    watched.readAt = Date.now();
    // The database is slow. This change is read after the read that goes on.
    if (watched.isReading) return this.readSoon(watched);
    watched.isReading = true;
    try {
      const before = watched.last;
      const now = await this.source.read(watched.place, before ?? null);
      watched.last = now;
      this.lastProblem = "";
      // A run saves every second, also when nothing is new.
      if (before === undefined || before?.json !== now?.json) {
        for (const callback of [...watched.callbacks]) callback(now);
      }
    } catch (error) {
      this.report(error);
      if (watched.callbacks.size > 0) this.readSoon(watched);
    } finally {
      watched.isReading = false;
    }
  }

  private glanceSoon() {
    this.isGlancing = this.watched.size > 0;
    if (this.isGlancing) setTimeout(() => this.glance(), this.everyMs);
  }

  private async glance() {
    const all = [...this.watched.values()];
    try {
      const glances =
        all.length > 0
          ? await this.source.glance(all.map(({ place }) => place))
          : [];
      for (const [at, watched] of all.entries()) {
        const { last } = watched;
        const isGone = watched.callbacks.size === 0;
        if (last === undefined || isGone) continue;
        if ((last?.glance ?? "") !== glances[at]) this.readSoon(watched);
      }
    } catch (error) {
      this.report(error);
    }
    this.glanceSoon();
  }

  /** Tried again every second, so the same problem is reported once. */
  private report(error: unknown) {
    if (String(error) === this.lastProblem) return;
    this.lastProblem = String(error);
    console.error("The watched runs could not be read", error);
  }
}
