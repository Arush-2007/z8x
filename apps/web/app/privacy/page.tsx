import type { Metadata } from "next";
import { connection } from "next/server";
import { brand } from "../../brand";
import { PrivacyPage } from "../../site/privacy-page";

export const metadata: Metadata = {
  title: `Privacy policy of ${brand.name}`,
  description: "What we save, for how long, and who gets it.",
};

export default async function Page() {
  // A build has no settings, and the page links to the address for signing in.
  await connection();
  return <PrivacyPage />;
}
