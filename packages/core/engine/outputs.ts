import type { FileStore } from "../contracts/file-store";
import type { SavedOutput } from "../contracts/items";
import type { JsonObject } from "../contracts/json";

const LARGEST_IN_ROW = 256 * 1024;
const SAMPLE_ITEMS = 20;

/** Where the large results of one run are kept. */
export interface ResultFiles {
  files: FileStore;
  workspaceId: string;
  runId: string;
}

/** Every file of a workspace lies in this folder. */
export const RUN_FILES = "runs";

/** Everything that a run saves in files lies there, and is deleted with it. */
export const folderOfRun = (runId: string) => `${RUN_FILES}/${runId}`;

/** The whole output, in the row if it is small and otherwise in a file. */
export async function inFull(
  items: JsonObject[],
  stepId: string,
  { files, workspaceId, runId }: ResultFiles,
): Promise<SavedOutput> {
  const text = JSON.stringify(items);
  // One UTF-16 unit is at most three bytes, so short texts need no counting.
  if (text.length * 3 <= LARGEST_IN_ROW) return { kind: "full", items };
  const data = new TextEncoder().encode(text);
  if (data.byteLength <= LARGEST_IN_ROW) return { kind: "full", items };

  // A new name every time: a worker that lost the run may still write a file,
  // and it must not replace the one that the saved row points to.
  const key = `${folderOfRun(runId)}/${stepId}-${crypto.randomUUID()}.json`;
  await files.save(workspaceId, key, { contentType: "application/json", data });
  return { kind: "file", key, count: items.length, bytes: data.byteLength };
}

/** About how much a saved output takes in memory, without reading its file. */
export function sizeOf(output: SavedOutput | null): number {
  if (output === null) return 0;
  return output.kind === "file"
    ? (output.bytes ?? LARGEST_IN_ROW)
    : JSON.stringify(output.items).length;
}

/** A count and the first items, for an output that no later step uses. */
export function asSample(items: JsonObject[]): SavedOutput {
  const sample: JsonObject[] = [];
  let size = 0;
  for (const item of items.slice(0, SAMPLE_ITEMS)) {
    size += JSON.stringify(item).length * 3;
    if (size > LARGEST_IN_ROW) break;
    sample.push(item);
  }
  return { kind: "sample", items: sample, count: items.length };
}

/** The items of a saved output. Of a sample, only the ones that were kept. */
export async function readItems(
  output: SavedOutput | null,
  { files, workspaceId }: ResultFiles,
): Promise<JsonObject[]> {
  if (output === null) return [];
  if (output.kind !== "file") return output.items;
  const data = await files.read(workspaceId, output.key);
  return JSON.parse(new TextDecoder().decode(data));
}
