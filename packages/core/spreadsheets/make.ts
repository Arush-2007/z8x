import type { FileStore } from "../contracts/file-store";
import { ANSWER_LOST } from "../contracts/items";
import type { JsonObject } from "../contracts/json";
import type {
  ClaimedSpreadsheet,
  MonthRow,
  MonthRun,
  RowPosition,
  SpreadsheetStore,
} from "../contracts/spreadsheet-store";
import type { PublishedWorkflow, WorkflowStep } from "../contracts/workflow";
import { readItems } from "../engine/outputs";
import { limits } from "../limits";
import { describeNodes, type SeenTab } from "../node-format";
import type { NodeList } from "../node-format/node-list";
import { withTitles } from "../references/given-names";
import { inOrder } from "../references/step-order";
import { FieldColumns } from "./fields";
import { type Cell, type Tab, writeWorkbook } from "./workbook";
import { joined } from "./zip";

const SECOND = 1_000;
export const CLAIM_MS = 120 * SECOND;
const RENEW_AFTER_MS = 20 * SECOND;
const PART_BYTES = 1024 * 1024;
const RUNS_AT_ONCE = 1_000;
const ROWS_AT_ONCE = 200;
const READ_BYTES = 8 * 1024 * 1024;

const RESULTS: Record<MonthRun["status"] | MonthRow["status"], string> = {
  succeeded: "Succeeded",
  done_with_errors: "Done with errors",
  failed: "Failed",
  stopped: "Stopped",
};
const WENT_WRONG = "What went wrong";

/** Another worker has it, nobody wants it any more, or this worker stops. */
export class NotWanted extends Error {}
/** Trying again would not help. The message is for the person. */
export class CannotBeMade extends Error {}

interface Source {
  asked: ClaimedSpreadsheet;
  spreadsheets: SpreadsheetStore;
  files: FileStore;
  nodes: NodeList;
  isStopping: () => boolean;
}

/**
 * Makes the file of one month and saves it in parts: a tab with the runs, and one
 * for each step with everything it gave. Only a few rows are in memory at a time.
 */
export async function makeSpreadsheet(source: Source): Promise<void> {
  const { asked, spreadsheets, isStopping } = source;
  let renewedAt = Date.now();
  /** Between two reads, because reading alone can take minutes. */
  const goOn = async () => {
    if (isStopping()) throw new NotWanted();
    if (Date.now() - renewedAt < RENEW_AFTER_MS) return;
    renewedAt = Date.now();
    if (!(await spreadsheets.renew(asked, { claimForMs: CLAIM_MS }))) {
      throw new NotWanted();
    }
  };

  const steps = stepsOf(await spreadsheets.readVersions(asked), source.nodes);
  const parts = new Parts(source);
  await writeWorkbook(tabsOf(steps, source, goOn), {
    timeZone: asked.timeZone,
    write: (bytes) => parts.add(bytes),
  });
  await parts.finish();
}

/** Collects the file until a part is full. */
class Parts {
  private waiting: Uint8Array[] = [];
  private waitingBytes = 0;
  private allBytes = 0;
  private place = 0;

  constructor(private readonly source: Source) {}

  async add(bytes: Uint8Array): Promise<void> {
    this.waiting.push(bytes);
    this.waitingBytes += bytes.byteLength;
    this.allBytes += bytes.byteLength;
    if (this.allBytes > limits.spreadsheetBytes) {
      throw new CannotBeMade(
        `This month has more than ${limits.spreadsheetBytes / 1_000_000} MB of data, which is too much for one spreadsheet.`,
      );
    }
    if (this.waitingBytes >= PART_BYTES) await this.finish();
  }

  async finish(): Promise<void> {
    if (this.waitingBytes === 0) return;
    const { spreadsheets, asked } = this.source;
    const data = joined(this.waiting);
    const part = { place: this.place++, data };
    this.waiting = [];
    this.waitingBytes = 0;
    if (!(await spreadsheets.savePart(asked, part))) throw new NotWanted();
  }
}

interface MonthStep {
  step: WorkflowStep;
  /** The names of its ways out, in every version. */
  ways: Record<string, string>;
  seenColumns: string[];
  output: ReturnType<typeof describeNodes>[number]["output"];
}

/** The steps of all versions, as the newest one that has them describes them. */
function stepsOf(versions: PublishedWorkflow[], nodes: NodeList): MonthStep[] {
  const outputs = new Map(
    describeNodes(nodes).map(({ type, version, output }) => [
      `${type}@${version}`,
      output,
    ]),
  );
  const steps = new Map<string, MonthStep>();
  for (const step of versions.flatMap(inOrder)) {
    const node = nodes.find(step.type, step.version);
    const names = node?.branchNames?.(step.settings) ?? {};
    const known = steps.get(step.id);
    if (known) {
      known.ways = { ...names, ...known.ways };
      continue;
    }
    const seen = step.settings.seen as Partial<SeenTab> | undefined;
    steps.set(step.id, {
      step,
      ways: names,
      seenColumns: seen?.columns ?? [],
      output: outputs.get(`${step.type}@${step.version}`) ?? {},
    });
  }
  return [...steps.values()];
}

async function* tabsOf(
  steps: MonthStep[],
  source: Source,
  goOn: () => Promise<void>,
): AsyncGenerator<Tab> {
  yield {
    name: "Runs",
    columns: [
      "Run",
      "Result",
      "Started",
      "Ended",
      "Run time (seconds)",
      "Waiting (seconds)",
      WENT_WRONG,
    ],
    rows: runRows(steps, source, goOn),
  };
  for (const step of steps) {
    // The columns stand at the top, so everything is read once before.
    const fields = new FieldColumns();
    const has = { items: false, ways: false, errors: false, notes: false };
    for await (const { item, way, error, note } of linesOf(
      step.step.id,
      source,
      goOn,
    )) {
      has.items = true;
      has.ways ||= way !== null;
      has.errors ||= error !== null;
      has.notes ||= note !== null;
      if (item) fields.see(withTitles(item, step.output));
    }
    if (!has.items) continue;

    const first = ["Run", "Time", "Result", ...(has.ways ? ["Path"] : [])];
    const last = [
      ...(has.errors ? [WENT_WRONG] : []),
      ...(has.notes ? ["Note"] : []),
    ];
    const columns = fields.columns(step.output, step.seenColumns, [
      ...first,
      ...last,
    ]);
    yield {
      name: step.step.name,
      columns: [...first, ...columns.map(({ title }) => title), ...last],
      rows: stepRows(),
    };

    async function* stepRows(): AsyncGenerator<Cell[]> {
      for await (const line of linesOf(step.step.id, source, goOn)) {
        const { row, way, error, note } = line;
        const item = line.item && withTitles(line.item, step.output);
        yield [
          ...[row.runName, row.finishedAt, RESULTS[row.status]],
          ...(has.ways ? [way && (step.ways[way] ?? way)] : []),
          ...columns.map(({ read }) => (item ? read(item) : null)),
          ...(has.errors ? [error && withStepNames(error, steps)] : []),
          ...(has.notes ? [note] : []),
        ];
      }
    }
  }
}

async function* runRows(
  steps: MonthStep[],
  { asked, spreadsheets }: Source,
  goOn: () => Promise<void>,
): AsyncGenerator<Cell[]> {
  const names = new Map(steps.map(({ step }) => [step.id, step.name]));
  let after = 0;
  while (true) {
    await goOn();
    const runs = await spreadsheets.readRuns(asked, {
      after,
      atMost: RUNS_AT_ONCE,
    });
    for (const run of runs) {
      const { startedAt, finishedAt, activeMs, errors } = run;
      const took = startedAt ? finishedAt.getTime() - startedAt.getTime() : 0;
      yield [
        run.name,
        RESULTS[run.status],
        startedAt,
        finishedAt,
        inSeconds(activeMs),
        inSeconds(Math.max(0, took - activeMs)),
        errors
          .map(({ stepId, error }) => {
            const name = names.get(stepId);
            const text = withStepNames(error, steps);
            return name ? `${name}: ${text}` : text;
          })
          .join("\n"),
      ];
    }
    const last = runs.at(-1);
    if (!last || runs.length < RUNS_AT_ONCE) return;
    after = last.number;
  }
}

const inSeconds = (ms: number) => Math.round(ms / 100) / 10;

/** The engine names steps by their ids in its messages. */
const withStepNames = (text: string, steps: MonthStep[]) =>
  steps.reduce(
    (all, { step }) => all.replaceAll(`“${step.id}”`, `“${step.name}”`),
    text,
  );

/** One line of the tab of a step. */
interface Line {
  row: MonthRow;
  /** Null if the step gave nothing, because it failed. */
  item: JsonObject | null;
  way: string | null;
  error: string | null;
  note: string | null;
}

async function* linesOf(
  stepId: string,
  { asked, spreadsheets, files }: Source,
  goOn: () => Promise<void>,
): AsyncGenerator<Line> {
  let after: RowPosition | null = null;
  do {
    await goOn();
    const page = await spreadsheets.readRows(asked, stepId, {
      after,
      atMost: ROWS_AT_ONCE,
      mostBytes: READ_BYTES,
    });
    for (const row of page.rows) {
      if (row.output?.kind === "file") await goOn();
      yield* linesOfRow(
        row,
        await readItems(row.output, {
          files,
          workspaceId: asked.workspaceId,
          runId: row.runId,
        }),
      );
    }
    after = page.next;
  } while (after);
}

function* linesOfRow(row: MonthRow, items: JsonObject[]): Generator<Line> {
  const { output, branches, error } = row;
  if (items.length === 0 && error !== null) {
    yield { row, item: null, way: null, error, note: null };
    return;
  }
  const count = output?.kind === "sample" ? output.count : items.length;
  const missing =
    count > items.length
      ? `Only the first ${items.length} of ${count} were kept, because no later step uses them`
      : null;
  if (items.length === 0 && missing) {
    // The first one alone was too large to keep.
    const note = `${count} not kept, because no later step uses them`;
    yield { row, item: null, way: null, error, note };
  }
  for (const [index, item] of items.entries()) {
    const isLost = Object.hasOwn(item, ANSWER_LOST);
    yield {
      row,
      item,
      way: branches?.[index] ?? null,
      error: index === 0 ? error : null,
      note: isLost
        ? "It arrived, but the app’s answer was lost"
        : index === items.length - 1
          ? missing
          : null,
    };
  }
}
