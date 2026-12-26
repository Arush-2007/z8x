import {
  MoreVerticalIcon,
  PackageOpenIcon,
  PlusIcon,
  SearchIcon,
  TrashIcon,
} from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "../lib/utils";
import { LongText } from "./long-text";
import { Button } from "./ui/button";
import { Card, CardContent, CardDescription, CardTitle } from "./ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "./ui/empty";
import { Input } from "./ui/input";

export function EntityHeader({
  title,
  description,
  newButtonHref,
  newButtonLabel,
}: {
  title: string;
  description: string;
  newButtonHref: string;
  newButtonLabel: string;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 rounded-3xl border border-border/70 bg-card/90 px-6 py-5 shadow-sm">
      <div className="flex min-w-0 flex-col">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      </div>
      <Button size="sm" className="rounded-full px-5" asChild>
        <Link href={newButtonHref}>
          <PlusIcon className="size-4" />
          {newButtonLabel}
        </Link>
      </Button>
    </div>
  );
}

export function EntityContainer({
  children,
  header,
  search,
  pagination,
}: {
  children: ReactNode;
  header?: ReactNode;
  search: ReactNode;
  pagination: ReactNode;
}) {
  return (
    <div className="h-full">
      <div className="mx-auto flex h-full w-full max-w-5xl flex-col gap-y-6">
        {header}
        <div className="flex h-full flex-col gap-y-4">
          {search}
          {children}
        </div>
        {pagination}
      </div>
    </div>
  );
}

export function EntitySearch({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <div className="relative ml-auto w-full max-w-sm">
      <SearchIcon className="absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input
        className="h-11 rounded-full border-border/80 bg-card pl-8 shadow-none"
        placeholder={placeholder}
        aria-label={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

/** Draws nothing when there is one page. */
export function EntityPagination({
  page,
  pages,
  onPageChange,
  disabled,
}: {
  page: number;
  pages: number;
  onPageChange: (page: number) => void;
  disabled: boolean;
}) {
  if (pages <= 1) return null;
  return (
    <div className="flex w-full items-center justify-between gap-x-2 rounded-3xl border border-border/70 bg-card/85 px-5">
      <div className="flex-1 text-sm text-muted-foreground">
        Page {page} of {pages}
      </div>
      <div className="flex items-center justify-end space-x-2 py-3.5">
        <Button
          disabled={page === 1 || disabled}
          variant="outline"
          size="sm"
          className="rounded-full"
          onClick={() => onPageChange(page - 1)}
        >
          Previous
        </Button>
        <Button
          disabled={page === pages || disabled}
          variant="outline"
          size="sm"
          className="rounded-full"
          onClick={() => onPageChange(page + 1)}
        >
          Next
        </Button>
      </div>
    </div>
  );
}

export function EmptyView({
  title = "No items",
  message,
  onNew,
  newButtonHref,
  newButtonLabel = "Add item",
}: {
  title?: string;
  message: string;
  /** What the button does, or where it leads. Without either there is none. */
  onNew?: () => void;
  newButtonHref?: string;
  newButtonLabel?: string;
}) {
  return (
    <div className="flex-1 flex justify-center items-center">
      <div className="max-w-sm mx-auto">
        <Empty className="rounded-3xl border border-dashed border-border/80 bg-card/90">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <PackageOpenIcon />
            </EmptyMedia>
          </EmptyHeader>
          <EmptyTitle>{title}</EmptyTitle>
          <EmptyDescription>{message}</EmptyDescription>
          {onNew && (
            <EmptyContent>
              <Button onClick={onNew}>{newButtonLabel}</Button>
            </EmptyContent>
          )}
          {newButtonHref && (
            <EmptyContent>
              <Button asChild>
                <Link href={newButtonHref}>{newButtonLabel}</Link>
              </Button>
            </EmptyContent>
          )}
        </Empty>
      </div>
    </div>
  );
}

/** One row of a list. The whole row is a link. */
export function EntityItem({
  href,
  title,
  titleBadge,
  subtitle,
  image,
  menuItems,
  onRemove,
  isRemoving,
}: {
  href: string;
  title: string;
  titleBadge?: ReactNode;
  subtitle: ReactNode;
  image: ReactNode;
  /** `DropdownMenuItem`s, shown above Delete. */
  menuItems?: ReactNode;
  onRemove: () => void;
  isRemoving: boolean;
}) {
  return (
    <Link href={href}>
      <Card
        className={cn(
          "cursor-pointer rounded-2xl border-border/70 p-4 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:bg-accent/35 hover:shadow-md",
          isRemoving && "opacity-50 cursor-not-allowed",
        )}
      >
        <CardContent className="flex flex-row items-center justify-between p-0">
          <div className="flex min-w-0 items-center gap-3">
            {image}
            <div className="min-w-0">
              <div className="flex min-w-0 items-center gap-2">
                <CardTitle className="min-w-0 text-base font-medium">
                  <LongText label="Name">{title}</LongText>
                </CardTitle>
                {titleBadge}
              </div>
              <CardDescription className="text-xs">
                <LongText label="Details">{subtitle}</LongText>
              </CardDescription>
            </div>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="icon"
                variant="ghost"
                className="rounded-full"
                aria-label={`Actions for ${title}`}
                disabled={isRemoving}
                // Stops the link around it.
                onClick={(event) => event.preventDefault()}
              >
                <MoreVerticalIcon className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              // The menu is drawn elsewhere, but for React it is still inside
              // the link.
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
              }}
            >
              {menuItems}
              {menuItems && <DropdownMenuSeparator />}
              <DropdownMenuItem onClick={onRemove}>
                <TrashIcon className="size-4" />
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </CardContent>
      </Card>
    </Link>
  );
}
