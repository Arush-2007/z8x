import type { ReactNode } from "react";
import { brand } from "../brand";
import { BrandLogo } from "../components/logo";
import { Button } from "../components/ui/button";
import { setting } from "../database";
import { owner } from "./owner";

/** The width that every part of the public pages keeps to. */
export const WIDTH = "mx-auto w-full max-w-6xl px-5";

/**
 * A public page, for people who are not signed in. Its links are plain ones,
 * because the domain itself serves only these pages, and signing in is at `app.`.
 *
 * @param opening what continues the coloured top, such as the title
 */
export function SitePage({
  opening,
  children,
}: {
  opening?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-svh flex-col bg-background">
      <header className="bg-[#1264d1] text-white">
        <nav
          aria-label="Main"
          className={`${WIDTH} flex flex-wrap items-center gap-x-6 gap-y-2 py-4.5`}
        >
          <a href="/" aria-label={brand.name} className="mr-auto flex">
            <BrandLogo shape="logo" height={32} />
          </a>
          <a href="/privacy" className="py-2 font-medium hover:underline">
            Privacy
          </a>
          <SignIn>Sign in</SignIn>
        </nav>
        {opening}
      </header>
      <main className="flex-1">{children}</main>
      <footer className="border-t py-7 text-muted-foreground text-sm">
        <div className={`${WIDTH} flex flex-wrap gap-x-7 gap-y-2`}>
          <span className="mr-auto">
            {brand.name}, {owner.name}, {owner.place}
          </span>
          <SiteLink href="/">Home</SiteLink>
          <SiteLink href="/privacy">Privacy policy</SiteLink>
          <Contact />
        </div>
      </footer>
    </div>
  );
}

export function SignIn({ children }: { children: string }) {
  return (
    <Button
      asChild
      size="lg"
      className="bg-white text-[#0f58bb] hover:bg-white/90"
    >
      <a href={`${setting("BETTER_AUTH_URL")}/login`}>{children}</a>
    </Button>
  );
}

export function SiteLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <a href={href} className="text-primary underline underline-offset-4">
      {children}
    </a>
  );
}

/** Where to write to the owner. */
export const Contact = () => (
  <SiteLink href={`mailto:${owner.email}`}>{owner.email}</SiteLink>
);
