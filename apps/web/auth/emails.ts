import { saveAccountEmail } from "@z8x/adapters/postgres";
import { emailContent } from "@z8x/core/emails";
import { brand } from "../brand";
import { database, setting } from "../database";
import { LINK_SECONDS } from "./links";

type Receiver = { email: string };
type Words = Parameters<typeof emailContent>[0];

const FOOTER = `If you did not ask for this, ignore this email, and nothing changes. The link works for one hour.`;

/** Saves the email. The worker sends it, and tries again if that fails. */
const save = (to: Receiver, words: Words) =>
  saveAccountEmail(database(), {
    to: to.email,
    ...emailContent(words),
    sendBefore: new Date(Date.now() + LINK_SECONDS * 1_000),
  });

/** The emails about signing in. */
export const accountEmails = {
  confirmAddress: (user: Receiver, url: string) =>
    save(user, {
      subject: `Confirm your ${brand.name} email address`,
      heading: "Confirm your email address",
      lines: [
        `Click below to confirm this address for your ${brand.name} account.`,
      ],
      button: { label: "Confirm email", url },
      footer: FOOTER,
    }),

  newPassword: (user: Receiver, url: string) =>
    save(user, {
      subject: `Choose a new ${brand.name} password`,
      heading: "Choose a new password",
      lines: [
        `Click below to choose a new password for your ${brand.name} account. Every device is signed out then.`,
      ],
      button: { label: "Choose a password", url },
      footer: FOOTER,
    }),

  alreadySignedUp: (user: Receiver) =>
    save(user, {
      subject: `You already have a ${brand.name} account`,
      heading: "You already have an account",
      lines: [
        "Somebody tried to sign up with this address. If it was you, login instead. There you can also choose a new password.",
      ],
      button: {
        label: "Login",
        url: new URL("/login", setting("BETTER_AUTH_URL")).href,
      },
      footer: "If it was not you, ignore this email, and nothing changes.",
    }),

  approveNewAddress: (user: Receiver, newEmail: string, url: string) =>
    save(user, {
      subject: `Approve your new ${brand.name} email address`,
      heading: "Approve your new email address",
      lines: [
        `Somebody asked to change the address of this account to ${newEmail}. Approve it below, and we send a second link to the new address.`,
      ],
      button: { label: "Approve change", url },
      footer: FOOTER,
    }),
};
