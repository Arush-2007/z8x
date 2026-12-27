import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { visitor } from "../auth/workspace";
import { brand } from "../brand";
import { HomePage } from "../site/home-page";

export const metadata: Metadata = {
  title: `${brand.name}: workflows for forms, sheets and emails`,
  description:
    "Build workflows between Google Forms, Google Sheets, Gmail and other services, and let them run by themselves.",
};

export default async function Page() {
  if (await visitor()) redirect("/workflows");
  return <HomePage />;
}
