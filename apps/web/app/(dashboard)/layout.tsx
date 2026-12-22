import type { ReactNode } from "react";
import { requireWorkspace } from "../../auth/workspace";
import { AppSidebar } from "../../components/app-sidebar";
import { SidebarInset, SidebarProvider } from "../../components/ui/sidebar";

/** The side bar. Each page still calls `requireWorkspace`. */
export default async function Layout({ children }: { children: ReactNode }) {
  const { user, workspace } = await requireWorkspace();
  return (
    <SidebarProvider>
      <AppSidebar user={user} workspaceName={workspace.name} />
      <SidebarInset className="bg-background">{children}</SidebarInset>
    </SidebarProvider>
  );
}
