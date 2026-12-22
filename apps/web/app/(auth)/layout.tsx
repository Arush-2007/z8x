import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { visitor } from "../../auth/workspace";
import { AuthLayout } from "../../components/auth/auth-layout";

export default async function Layout({ children }: { children: ReactNode }) {
  if (await visitor()) redirect("/workflows");
  return <AuthLayout>{children}</AuthLayout>;
}
