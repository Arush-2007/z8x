import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { KeyVault, Sealer } from "@z8x/core/contracts";
import { PermanentError } from "@z8x/core/node-format";

/** Makes a new key for one secret, open and locked. */
export interface KeyMaker {
  newKey(workspaceId: string): Promise<{
    key: Uint8Array;
    lockedKey: Uint8Array<ArrayBuffer>;
    masterKeyVersion: string;
  }>;
}

/** The key that locks all others. It never leaves its place. */
export interface MasterKey extends KeyMaker {
  /** Throws a `PermanentError` for a key that it did not lock for this workspace. */
  unlock(
    workspaceId: string,
    locked: { lockedKey: Uint8Array; masterKeyVersion: string },
  ): Promise<Uint8Array>;
}

const CIPHER = "aes-256-gcm";
const IV_BYTES = 12;
const TAG_BYTES = 16;

/**
 * Encrypts each secret with a key of its own, so that the master key only ever
 * sees keys. The workspace's id is part of both seals. A secret that is copied to
 * another workspace cannot be opened there.
 *
 * The saved bytes are the IV, the tag and the encrypted text.
 */
const newSealWith =
  (master: KeyMaker): KeyVault["newSeal"] =>
  async (workspaceId) => {
    const { key, lockedKey, masterKeyVersion } =
      await master.newKey(workspaceId);
    return (secret) => {
      const iv = randomBytes(IV_BYTES);
      const cipher = createCipheriv(CIPHER, key, iv);
      cipher.setAAD(Buffer.from(workspaceId));
      const text = Buffer.concat([
        cipher.update(secret, "utf8"),
        cipher.final(),
      ]);
      return {
        encryptedData: Uint8Array.from(
          Buffer.concat([iv, cipher.getAuthTag(), text]),
        ),
        lockedKey,
        masterKeyVersion,
      };
    };
  };

export function sealerWith(master: KeyMaker): Sealer {
  const newSeal = newSealWith(master);
  return {
    seal: async (workspaceId, secret) => (await newSeal(workspaceId))(secret),
  };
}

/** Only for the worker. */
export function keyVaultWith(master: MasterKey): KeyVault {
  return {
    ...sealerWith(master),
    newSeal: newSealWith(master),
    async open(workspaceId, { encryptedData, ...locked }) {
      const key = await master.unlock(workspaceId, locked);
      const bytes = Buffer.from(encryptedData);
      try {
        const decipher = createDecipheriv(
          CIPHER,
          key,
          bytes.subarray(0, IV_BYTES),
        );
        decipher.setAAD(Buffer.from(workspaceId));
        decipher.setAuthTag(bytes.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
        return Buffer.concat([
          decipher.update(bytes.subarray(IV_BYTES + TAG_BYTES)),
          decipher.final(),
        ]).toString("utf8");
      } catch {
        throw cannotOpen();
      }
    },
  };
}

export const cannotOpen = () =>
  new PermanentError("This connection cannot be opened. Connect it again.");
