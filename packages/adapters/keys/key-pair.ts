import {
  constants,
  createHash,
  createPrivateKey,
  createPublicKey,
  type KeyObject,
  privateDecrypt,
  publicEncrypt,
  randomBytes,
} from "node:crypto";
import { cannotOpen, type KeyMaker, type MasterKey } from "./envelope";

const SMALLEST_KEY_BITS = 3072;

/**
 * A master key of our own, in two halves. The web app gets the half that locks,
 * and the worker the half that opens. So nobody who gets into the web app can
 * open a saved login, and logins move to any host together with the settings.
 *
 * Each half is one line of base64, as `deploy/manage.sh settings` makes it.
 */
export function lockingKey(text: string): KeyMaker {
  return keyMaker(
    readKey("LOGIN_LOCKING_KEY", "public", () =>
      createPublicKey({ ...derOf(text), type: "spki" }),
    ),
  );
}

/** Also locks, because the worker saves the logins that it has renewed. */
export function openingKey(text: string): MasterKey {
  const key = readKey("LOGIN_OPENING_KEY", "private", () =>
    createPrivateKey({ ...derOf(text), type: "pkcs8" }),
  );
  const publicKey = createPublicKey(key);
  const version = versionOf(publicKey);
  return {
    ...keyMaker(publicKey),
    async unlock(workspaceId, { lockedKey, masterKeyVersion }) {
      if (masterKeyVersion !== version) throw cannotOpen();
      try {
        return privateDecrypt({ key, ...lockedFor(workspaceId) }, lockedKey);
      } catch {
        throw cannotOpen();
      }
    },
  };
}

function keyMaker(publicKey: KeyObject): KeyMaker {
  const masterKeyVersion = versionOf(publicKey);
  return {
    async newKey(workspaceId) {
      const key = randomBytes(32);
      const locked = publicEncrypt(
        { key: publicKey, ...lockedFor(workspaceId) },
        key,
      );
      return { key, lockedKey: Uint8Array.from(locked), masterKeyVersion };
    },
  };
}

/** RSA-OAEP. The workspace's id is its label, so it opens for no other one. */
const lockedFor = (workspaceId: string) => ({
  padding: constants.RSA_PKCS1_OAEP_PADDING,
  oaepHash: "sha256",
  oaepLabel: Buffer.from(workspaceId),
});

/** Tells two pairs apart. */
const versionOf = (publicKey: KeyObject) =>
  `pair:${createHash("sha256")
    .update(publicKey.export({ format: "der", type: "spki" }))
    .digest("hex")
    .slice(0, 16)}`;

const derOf = (text: string) => ({
  key: Buffer.from(text, "base64"),
  format: "der" as const,
});

function readKey(
  name: string,
  half: "public" | "private",
  read: () => KeyObject,
): KeyObject {
  try {
    const key = read();
    const bits = key.asymmetricKeyDetails?.modulusLength ?? 0;
    if (key.asymmetricKeyType === "rsa" && bits >= SMALLEST_KEY_BITS) {
      return key;
    }
  } catch {
    // The reason could hold a part of the key.
  }
  throw new Error(
    `${name} must be the ${half} half of the pair that \`manage.sh settings\` makes`,
  );
}
