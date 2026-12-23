import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import { cannotOpen, type MasterKey } from "../keys/envelope";

const CIPHER = "aes-256-gcm";
const IV_BYTES = 12;
const TAG_BYTES = 16;

/**
 * A master key from the settings, for development. Both programs hold it, so it
 * does not keep the web app from opening a secret. KMS does.
 */
export function localMasterKey(hex: string): MasterKey {
  if (!/^[0-9a-f]{64}$/i.test(hex)) {
    throw new Error("LOCAL_MASTER_KEY must be 64 characters from 0-9 and a-f");
  }
  const master = Buffer.from(hex, "hex");
  // Tells two keys apart without giving either away.
  const version = `local:${createHash("sha256").update(master).digest("hex").slice(0, 12)}`;
  return {
    async newKey(workspaceId) {
      const key = randomBytes(32);
      const iv = randomBytes(IV_BYTES);
      const cipher = createCipheriv(CIPHER, master, iv);
      cipher.setAAD(Buffer.from(workspaceId));
      const locked = Buffer.concat([cipher.update(key), cipher.final()]);
      return {
        key,
        lockedKey: Uint8Array.from(
          Buffer.concat([iv, cipher.getAuthTag(), locked]),
        ),
        masterKeyVersion: version,
      };
    },
    async unlock(workspaceId, { lockedKey, masterKeyVersion }) {
      if (masterKeyVersion !== version) throw cannotOpen();
      const bytes = Buffer.from(lockedKey);
      try {
        const iv = bytes.subarray(0, IV_BYTES);
        const decipher = createDecipheriv(CIPHER, master, iv);
        decipher.setAAD(Buffer.from(workspaceId));
        decipher.setAuthTag(bytes.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
        return Buffer.concat([
          decipher.update(bytes.subarray(IV_BYTES + TAG_BYTES)),
          decipher.final(),
        ]);
      } catch {
        throw cannotOpen();
      }
    },
  };
}
