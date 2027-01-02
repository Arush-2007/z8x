import type { ReactNode } from "react";
import { requireWorkspace } from "../../auth/workspace";
import { AppSidebar } from "../../components/app-sidebar";
import { PagesWithSidebar } from "../../components/pages-with-sidebar";
import { SidebarInset } from "../../components/ui/sidebar";
import { PlanEndedLine } from "../../plan/plan-ended-line";

/** The side bar. Each page still calls `requireWorkspace`. */
export default async function Layout({ children }: { children: ReactNode }) {
  const { user, workspace } = await requireWorkspace();
  return (
    <PagesWithSidebar>
      <AppSidebar user={user} workspaceName={workspace.name} />
      <SidebarInset className="h-svh overflow-hidden bg-background">
        <PlanEndedLine plan={workspace.plan} paidUntil={workspace.paidUntil} />
        {children}
      </SidebarInset>
    </PagesWithSidebar>
  );
}
