import { readVisitor, type Visitor } from "@z8x/adapters/postgres";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { database } from "../database";
import { auth } from "./better-auth";

/**
 * The person asking and their workspace, or null when nobody is signed in. The
 * layout and the page can both ask: the database is read once per page.
 */
export const visitor = cache(async (): Promise<Visitor | null> => {
  // First, so that Next.js knows not to do this while building.
  const sent = await headers();
  const token = await auth().api.readSessionToken({ headers: sent });
  return token ? readVisitor(database(), token) : null;
});

/**
 * Every page, action and route calls this first, and passes the workspace's id
 * to every query. It comes from the session, never from the browser's request.
 */
export async function requireWorkspace(): Promise<Visitor> {
  return (await visitor()) ?? redirect("/login");
}
