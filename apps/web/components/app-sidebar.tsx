"use client";

import {
  FolderOpenIcon,
  HistoryIcon,
  KeyIcon,
  LayoutGridIcon,
  SettingsIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useId } from "react";
import { brand } from "../brand";
import { later } from "./later";
import { BrandLogo } from "./logo";
import { LongText } from "./long-text";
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
import { useMenu } from "./use-menu";
import { UserAvatar } from "./user-avatar";

const UserMenu = later(() =>
  import("./user-menu").then((loaded) => loaded.UserMenu),
);

const links = [
  { title: "Workflows", icon: FolderOpenIcon, url: "/workflows" },
  { title: "Credentials", icon: KeyIcon, url: "/credentials" },
  { title: "Settings", icon: SettingsIcon, url: "/settings" },
  { title: "Executions", icon: HistoryIcon, url: "/executions" },
];

export function AppSidebar({
  user,
  workspaceName,
}: {
  user: { name: string; email: string; image: string | null };
  workspaceName: string;
}) {
  const pathname = usePathname();
  const userId = useId();
  const { buttonProps, menuProps } = useMenu(UserMenu);
  // Sliding would make the canvas in the editor stutter.
  const isEditor = pathname.startsWith("/workflows/");

  return (
    <Sidebar
      collapsible="icon"
      noAnimation={isEditor}
      className="border-r border-sidebar-border/70 bg-sidebar"
    >
      <SidebarHeader className="gap-y-4 border-b border-sidebar-border/70 p-4 group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:gap-y-7 group-data-[collapsible=icon]:border-0 group-data-[collapsible=icon]:p-0 group-data-[collapsible=icon]:pt-2">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              asChild
              className="h-11 gap-x-3 rounded-2xl px-3 group-data-[collapsible=icon]:mx-auto group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:!h-10 group-data-[collapsible=icon]:!w-9 group-data-[collapsible=icon]:!p-0.5"
            >
              <Link href="/workflows" aria-label={brand.name}>
                <BrandLogo
                  shape="logo"
                  height={33}
                  className="group-data-[collapsible=icon]:hidden"
                />
                <BrandLogo
                  shape="mark"
                  height={28}
                  className="hidden group-data-[collapsible=icon]:block"
                />
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        <div className="rounded-2xl border border-sidebar-border/70 bg-sidebar-accent/45 p-3.5 group-data-[collapsible=icon]:border-0 group-data-[collapsible=icon]:bg-transparent group-data-[collapsible=icon]:p-0">
          <div className="flex items-center gap-2 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:gap-0">
            <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary">
              <LayoutGridIcon className="size-4" />
            </span>
            <div className="min-w-0 group-data-[collapsible=icon]:hidden">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                Current Space
              </p>
              <p className="text-sm font-semibold">
                <LongText label="Current space">{workspaceName}</LongText>
              </p>
            </div>
          </div>
        </div>
      </SidebarHeader>
      <SidebarContent className="px-2 py-4 group-data-[collapsible=icon]:px-0 group-data-[collapsible=icon]:py-0">
        <SidebarGroup>
          <SidebarGroupLabel className="px-3 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground/90 group-data-[collapsible=icon]:hidden">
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
                    className="h-10 gap-x-3 rounded-xl px-3 text-[13px] font-semibold transition-all duration-200 data-[active=true]:bg-primary data-[active=true]:text-primary-foreground data-[active=true]:shadow-sm hover:bg-sidebar-accent/80 group-data-[collapsible=icon]:mx-auto group-data-[collapsible=icon]:!size-9 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:!p-0 group-data-[collapsible=icon]:[&>span]:sr-only"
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
      <SidebarFooter className="border-t border-sidebar-border/70 px-2 py-3 group-data-[collapsible=icon]:border-0 group-data-[collapsible=icon]:px-0">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              asChild
              tooltip={user.name}
              className="relative h-12 gap-x-3 rounded-xl px-2 transition-all duration-200 hover:bg-sidebar-accent/80 group-data-[collapsible=icon]:mx-auto group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:!size-10 group-data-[collapsible=icon]:!p-0.5"
            >
              <div>
                {/* Beside the texts, whose dots are buttons too. */}
                <button
                  {...buttonProps}
                  type="button"
                  aria-labelledby={userId}
                  className="absolute inset-0 cursor-pointer rounded-xl outline-none ring-inset ring-sidebar-ring focus-visible:ring-2"
                />
                <UserAvatar
                  name={user.name}
                  email={user.email}
                  image={user.image}
                />
                <div
                  id={userId}
                  className="min-w-0 text-left group-data-[collapsible=icon]:hidden"
                >
                  <p className="text-[13px] font-semibold leading-tight">
                    <LongText label="Name">{user.name}</LongText>
                  </p>
                  <p className="text-[11px] leading-tight text-muted-foreground">
                    <LongText label="Email address">{user.email}</LongText>
                  </p>
                </div>
              </div>
            </SidebarMenuButton>
            {menuProps && <UserMenu {...menuProps} />}
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}
