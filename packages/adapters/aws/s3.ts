import { setTimeout } from "node:timers/promises";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  type S3ServiceException,
} from "@aws-sdk/client-s3";
import type { FileStore } from "@z8x/core/contracts";

const REMOVED_AT_ONCE = 10;

/** How long to go on when the host is away or too slow. Tests make these shorter. */
export interface S3Patience {
  /** For one try, with the whole content. A host may take a call and never answer. */
  tryMs: number;
  /**
   * For all tries together. A run that cannot save or read a result stops, and
   * after a send only a person can say how it goes on. So this outlasts a short
   * fault. Five such waits, one for each of `crashesPerRun`, still fit into
   * `activeMinutesPerRun`.
   */
  allTriesMs: number;
}

const usualPatience: S3Patience = { tryMs: 30_000, allTriesMs: 5 * 60_000 };

export interface S3Settings {
  bucket: string;
  region: string;
  /** Null for S3 in AWS. Other hosts that speak S3 have an address of their own. */
  endpoint: string | null;
  /** Null when the server has a role in AWS that may use the bucket. */
  key: { accessKeyId: string; secretAccessKey: string } | null;
}

/**
 * Keeps files in a private bucket of S3, or of any host that speaks S3. Each key
 * begins with the workspace's id.
 */
export function s3FileStore(
  { bucket, region, endpoint, key }: S3Settings,
  patience = usualPatience,
): FileStore {
  const s3 = new S3Client({
    region,
    endpoint: endpoint ?? undefined,
    credentials: key ?? undefined,
    // A bucket's own host name would need a certificate that not every host has.
    forcePathStyle: endpoint !== null,
    // `untilAnswered` tries again, because this would give up within a second.
    maxAttempts: 1,
    requestHandler: { connectionTimeout: 3_000 },
    // The newer checksums are not known to every host that speaks S3.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  // Nobody waits for these, and what stays is deleted an hour later.
  const removing = { ...patience, allTriesMs: patience.tryMs };
  const remove = (Key: string) =>
    untilAnswered(
      (abortSignal) =>
        s3.send(new DeleteObjectCommand({ Bucket: bucket, Key }), {
          abortSignal,
        }),
      removing,
    );

  return {
    async save(workspaceId, key, { contentType, data }) {
      const file = {
        Bucket: bucket,
        Key: keyIn(workspaceId, key),
        ContentType: contentType,
        Body: data,
      };
      await untilAnswered(
        (abortSignal) => s3.send(new PutObjectCommand(file), { abortSignal }),
        patience,
      );
    },
    async read(workspaceId, key) {
      const file = { Bucket: bucket, Key: keyIn(workspaceId, key) };
      return untilAnswered(async (abortSignal) => {
        const { Body } = await s3.send(new GetObjectCommand(file), {
          abortSignal,
        });
        if (!Body) throw new Error("The file came back without its content");
        return Body.transformToByteArray();
      }, patience);
    },
    async remove(workspaceId, key) {
      await remove(keyIn(workspaceId, key));
    },
    async removeFolder(workspaceId, folder) {
      const Prefix = `${keyIn(workspaceId, folder)}/`;
      let next: string | undefined;
      do {
        const page = { Bucket: bucket, Prefix, ContinuationToken: next };
        const { Contents = [], NextContinuationToken } = await untilAnswered(
          (abortSignal) =>
            s3.send(new ListObjectsV2Command(page), { abortSignal }),
          removing,
        );
        const keys = Contents.flatMap(({ Key }) => Key ?? []);
        for (let at = 0; at < keys.length; at += REMOVED_AT_ONCE) {
          await Promise.all(keys.slice(at, at + REMOVED_AT_ONCE).map(remove));
        }
        next = NextContinuationToken;
      } while (next);
    },
  };
}

const LONGEST_DELAY_MS = 5_000;

/**
 * Tries again until the host answers. Every call here can be repeated, because it
 * writes, reads or deletes the same file as before.
 */
async function untilAnswered<Result>(
  work: (signal: AbortSignal) => Promise<Result>,
  { tryMs, allTriesMs }: S3Patience,
): Promise<Result> {
  const end = Date.now() + allTriesMs;
  for (let delay = 200; ; delay = Math.min(delay * 2, LONGEST_DELAY_MS)) {
    try {
      return await inTime(work, tryMs);
    } catch (error) {
      if (!isPassing(error) || Date.now() + delay > end) throw error;
    }
    // Not all at the same moment, when many runs wait for the same host.
    await setTimeout(delay * (0.5 + Math.random() / 2));
  }
}

/** Gives up after a while, also if the host stops in the middle of a file. */
async function inTime<Result>(
  work: (signal: AbortSignal) => Promise<Result>,
  ms: number,
): Promise<Result> {
  const signal = AbortSignal.timeout(ms);
  const late = new Promise<never>((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason));
  });
  return Promise.race([work(signal), late]);
}

/** Whether the same call can work a moment later. */
function isPassing(error: unknown): boolean {
  const { $metadata, name } = error as Partial<S3ServiceException>;
  const status = $metadata?.httpStatusCode;
  // Without an answer, the host could not be reached or stopped in the middle.
  if (status === undefined || status >= 500 || status === 429) return true;
  // It got too little of the file in time, or the clocks differ. The client
  // corrects its clock after the first such answer.
  return name === "RequestTimeout" || name === "RequestTimeTooSkewed";
}

function keyIn(workspaceId: string, key: string): string {
  const isOnePart = !workspaceId.includes("/");
  const parts = [workspaceId, ...key.split("/")];
  if (!isOnePart || parts.some((part) => ["", ".", ".."].includes(part))) {
    throw new Error("A file's key cannot lead out of its workspace");
  }
  return parts.join("/");
}

type Env = Record<string, string | undefined>;

/** Null when no bucket is set. Throws when the settings cannot be right. */
export function s3Settings(env: Env): S3Settings | null {
  const {
    FILES_BUCKET: bucket,
    FILES_REGION: region,
    FILES_ENDPOINT: endpoint,
    FILES_KEY_ID: accessKeyId,
    FILES_SECRET_KEY: secretAccessKey,
  } = env;
  if (!bucket) return null;
  if (!region) throw new Error("FILES_REGION is not set");
  if (endpoint && !/^https?:\/\//.test(endpoint)) {
    throw new Error(
      "FILES_ENDPOINT must be an address, such as https://blr1.digitaloceanspaces.com",
    );
  }
  if (!accessKeyId !== !secretAccessKey) {
    throw new Error("Set both FILES_KEY_ID and FILES_SECRET_KEY, or neither");
  }
  return {
    bucket,
    region,
    endpoint: endpoint || null,
    key:
      accessKeyId && secretAccessKey ? { accessKeyId, secretAccessKey } : null,
  };
}
