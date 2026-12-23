import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import type { FileStore } from "@z8x/core/contracts";

const REMOVED_AT_ONCE = 10;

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
export function s3FileStore({
  bucket,
  region,
  endpoint,
  key,
}: S3Settings): FileStore {
  const s3 = new S3Client({
    region,
    endpoint: endpoint ?? undefined,
    credentials: key ?? undefined,
    // A bucket's own host name would need a certificate that not every host has.
    forcePathStyle: endpoint !== null,
    maxAttempts: 5,
    requestHandler: { connectionTimeout: 3_000, requestTimeout: 30_000 },
    // The newer checksums are not known to every host that speaks S3.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  const remove = (Key: string) =>
    s3.send(new DeleteObjectCommand({ Bucket: bucket, Key }));

  return {
    async save(workspaceId, key, { contentType, data }) {
      await s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: keyIn(workspaceId, key),
          ContentType: contentType,
          Body: data,
        }),
      );
    },
    async read(workspaceId, key) {
      const { Body } = await s3.send(
        new GetObjectCommand({ Bucket: bucket, Key: keyIn(workspaceId, key) }),
      );
      if (!Body) throw new Error("The file came back without its content");
      return Body.transformToByteArray();
    },
    async remove(workspaceId, key) {
      await remove(keyIn(workspaceId, key));
    },
    async removeFolder(workspaceId, folder) {
      const Prefix = `${keyIn(workspaceId, folder)}/`;
      let next: string | undefined;
      do {
        const { Contents = [], NextContinuationToken } = await s3.send(
          new ListObjectsV2Command({
            Bucket: bucket,
            Prefix,
            ContinuationToken: next,
          }),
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
