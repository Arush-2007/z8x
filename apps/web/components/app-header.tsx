import Link from "next/link";
import { brand } from "../brand";
import { AppHeaderNotifications } from "./app-header-notifications";
import { BrandLogo } from "./logo";
import { ThemeToggle } from "./theme-toggle";
import { SidebarTrigger } from "./ui/sidebar";

export function AppHeader() {
  return (
    <header className="shrink-0 z-30 border-b border-border/70 bg-background/90 backdrop-blur-xl supports-[backdrop-filter]:bg-background/70">
      <div className="mx-auto flex h-16 w-full max-w-[1400px] items-center gap-3 px-4 md:px-6">
        <SidebarTrigger />
        {/* Wider windows show the side bar, which has the logo. */}
        <Link href="/workflows" aria-label={brand.name} className="md:hidden">
          <BrandLogo shape="logo" height={33} className="block" />
        </Link>
        <div className="ml-auto flex items-center gap-2">
          <ThemeToggle />
          <AppHeaderNotifications />
        </div>
      </div>
    </header>
  );
}
