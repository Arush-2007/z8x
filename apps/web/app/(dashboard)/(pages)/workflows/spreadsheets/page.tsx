import { readWorkflowsOfMonth } from "@z8x/adapters/postgres";
import { notFound } from "next/navigation";
import { requireWorkspace } from "../../../../../auth/workspace";
import { database } from "../../../../../database";
import { SpreadsheetsPage } from "../../../../../spreadsheets/spreadsheets-page";

export default async function Page({
  searchParams,
}: PageProps<"/workflows/spreadsheets">) {
  const { workspace } = await requireWorkspace();
  const { month } = await searchParams;
  if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    notFound();
  }
  const workflows = await readWorkflowsOfMonth(database(), workspace.id, month);
  return <SpreadsheetsPage month={month} workflows={workflows} />;
}
