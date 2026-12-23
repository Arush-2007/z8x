import {
  DecryptCommand,
  GenerateDataKeyCommand,
  KMSClient,
  KMSServiceException,
} from "@aws-sdk/client-kms";
import { TemporaryError } from "@z8x/core/node-format";
import { cannotOpen, type MasterKey } from "../keys/envelope";

/** Answers that say this key was not locked by us, for this workspace. */
const REFUSED = ["InvalidCiphertextException", "IncorrectKeyException"];

/**
 * A master key in AWS, instead of our own pair. It never leaves KMS, and each program may only do what
 * its AWS role allows: `kms:GenerateDataKey` for the web app, and also
 * `kms:Decrypt` for the worker. The workspace's id is the encryption context, so
 * KMS itself refuses to unlock a key for another workspace.
 */
export function kmsMasterKey(arn: string): MasterKey {
  const region = arn.split(":")[3];
  if (!/^arn:[^:]+:kms:[^:]+:\d+:key\/.+/.test(arn)) {
    throw new Error(
      "KMS_KEY_ARN must be the ARN of a key, such as arn:aws:kms:ap-south-1:111122223333:key/…",
    );
  }
  const kms = new KMSClient({
    region,
    maxAttempts: 3,
    requestHandler: { connectionTimeout: 2_000, requestTimeout: 3_000 },
  });
  const context = (workspaceId: string) => ({ workspaceId });

  return {
    async newKey(workspaceId) {
      const { Plaintext, CiphertextBlob, KeyId } = await answer(() =>
        kms.send(
          new GenerateDataKeyCommand({
            KeyId: arn,
            KeySpec: "AES_256",
            EncryptionContext: context(workspaceId),
          }),
        ),
      );
      if (!Plaintext || !CiphertextBlob) throw noAnswer();
      return {
        key: Plaintext,
        lockedKey: Uint8Array.from(CiphertextBlob),
        masterKeyVersion: KeyId ?? arn,
      };
    },

    async unlock(workspaceId, { lockedKey, masterKeyVersion }) {
      // Locked by a local key, or by a key of somebody else.
      if (!masterKeyVersion.startsWith("arn:")) throw cannotOpen();
      const { Plaintext } = await answer(() =>
        kms.send(
          new DecryptCommand({
            KeyId: masterKeyVersion,
            CiphertextBlob: lockedKey,
            EncryptionContext: context(workspaceId),
          }),
        ),
      );
      if (!Plaintext) throw noAnswer();
      return Plaintext;
    },
  };
}

async function answer<T>(ask: () => Promise<T>): Promise<T> {
  try {
    return await ask();
  } catch (error) {
    if (error instanceof KMSServiceException && REFUSED.includes(error.name)) {
      throw cannotOpen();
    }
    // Also a missing permission: it is ours to repair, and no customer's fault.
    // The name says which one it was, and holds nothing secret.
    console.error(
      `KMS did not answer: ${error instanceof Error ? error.name : "unknown"}`,
    );
    throw noAnswer();
  }
}

const noAnswer = () =>
  new TemporaryError("Saved logins cannot be opened or saved at the moment");
