import type { ReactNode } from "react";
import { requireWorkspace } from "../../auth/workspace";
import { AppHeader } from "../../components/app-header";
import { AppSidebar } from "../../components/app-sidebar";
import { SidebarInset, SidebarProvider } from "../../components/ui/sidebar";

/** The side bar and the top bar. Each page still calls `requireWorkspace`. */
export default async function Layout({ children }: { children: ReactNode }) {
  const { user, workspace } = await requireWorkspace();
  return (
    <SidebarProvider>
      <AppSidebar user={user} workspaceName={workspace.name} />
      <SidebarInset className="bg-background">
        <div className="flex h-svh flex-col overflow-hidden">
          <AppHeader />
          <div className="min-h-0 flex-1 overflow-y-auto">
            <main className="w-full px-4 py-6 md:px-6">{children}</main>
          </div>
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
