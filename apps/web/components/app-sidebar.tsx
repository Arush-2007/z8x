"use client";

import {
  FolderOpenIcon,
  HistoryIcon,
  KeyIcon,
  LayoutGridIcon,
  LogOutIcon,
  SettingsIcon,
  UserRoundIcon,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { toast } from "sonner";
import { authRequest } from "../auth/request";
import { brand } from "../brand";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "./ui/sidebar";
import { UserAvatar } from "./user-avatar";

const links = [
  { title: "Workflows", icon: FolderOpenIcon, url: "/workflows" },
  { title: "Credentials", icon: KeyIcon, url: "/credentials" },
  { title: "Settings", icon: SettingsIcon, url: "/settings" },
  { title: "Executions", icon: HistoryIcon, url: "/executions" },
];

async function signOut() {
  const { problem } = await authRequest("/sign-out");
  // A full load, so that nothing of this person stays in the browser.
  if (problem === undefined) window.location.assign("/login");
  else toast.error(problem);
}

export function AppSidebar({
  user,
  workspaceName,
}: {
  user: { name: string; email: string; image: string | null };
  workspaceName: string;
}) {
  const pathname = usePathname();
  // Sliding would make the canvas in the editor stutter.
  const isEditor = pathname.startsWith("/workflows/");

  return (
    <Sidebar
      collapsible="icon"
      noAnimation={isEditor}
      className="border-r border-sidebar-border/70 bg-sidebar"
    >
      <SidebarHeader className="gap-y-4 border-b border-sidebar-border/70 p-4 group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:px-2">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              asChild
              className="h-11 gap-x-3 rounded-2xl px-3 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:!h-11 group-data-[collapsible=icon]:!w-8 group-data-[collapsible=icon]:!p-0.5"
            >
              <Link href="/workflows">
                <Image
                  src={brand.logo}
                  alt=""
                  width={28}
                  height={28}
                  unoptimized
                  className="shrink-0"
                />
                <span className="text-sm font-semibold tracking-tight group-data-[collapsible=icon]:hidden">
                  {brand.name}
                </span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        <div className="rounded-2xl border border-sidebar-border/70 bg-sidebar-accent/45 p-3.5 group-data-[collapsible=icon]:border-0 group-data-[collapsible=icon]:bg-transparent group-data-[collapsible=icon]:px-0.5">
          <div className="flex items-center gap-2 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:gap-0">
            <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary">
              <LayoutGridIcon className="size-4" />
            </span>
            <div className="min-w-0 group-data-[collapsible=icon]:hidden">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                Current Space
              </p>
              <p className="truncate text-sm font-semibold">{workspaceName}</p>
            </div>
          </div>
        </div>
      </SidebarHeader>
      <SidebarContent className="px-2 py-4 group-data-[collapsible=icon]:px-0">
        <SidebarGroup>
          <SidebarGroupLabel className="px-3 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground/90 group-data-[collapsible=icon]:mt-0">
            Workspace
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu className="gap-y-1.5">
              {links.map((item) => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton
                    tooltip={item.title}
                    isActive={pathname.startsWith(item.url)}
                    asChild
                    className="h-10 gap-x-3 rounded-xl px-3 text-[13px] font-semibold transition-all duration-200 data-[active=true]:bg-primary data-[active=true]:text-primary-foreground data-[active=true]:shadow-sm hover:bg-sidebar-accent/80 group-data-[collapsible=icon]:!h-10 group-data-[collapsible=icon]:!w-8"
                  >
                    <Link href={item.url}>
                      <item.icon className="size-4" />
                      <span>{item.title}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="border-t border-sidebar-border/70 px-2 py-3">
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton
                  tooltip={user.name}
                  className="h-12 gap-x-3 rounded-xl px-2 transition-all duration-200 hover:bg-sidebar-accent/80 group-data-[collapsible=icon]:!h-10 group-data-[collapsible=icon]:!w-8 group-data-[collapsible=icon]:!p-0.5"
                >
                  <UserAvatar
                    name={user.name}
                    email={user.email}
                    image={user.image}
                  />
                  <div className="min-w-0 text-left group-data-[collapsible=icon]:hidden">
                    <p className="truncate text-[13px] font-semibold leading-tight">
                      {user.name}
                    </p>
                    <p className="truncate text-[11px] leading-tight text-muted-foreground">
                      {user.email}
                    </p>
                  </div>
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" side="top" className="w-52">
                <DropdownMenuItem asChild>
                  <Link href="/profile">
                    <UserRoundIcon className="size-4" />
                    Profile
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onClick={signOut}>
                  <LogOutIcon className="size-4" />
                  Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}
