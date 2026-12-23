import type { ReactNode } from "react";
import { AppHeader } from "../../../components/app-header";

/** The top bar of every page but the editor, which has its own. */
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <AppHeader />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <main className="w-full px-4 py-6 md:px-6">{children}</main>
      </div>
    </div>
  );
}
