import Link from "next/link";
import type { ReactNode } from "react";
import { brand } from "../../brand";
import { BrandLogo } from "../logo";

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="relative flex min-h-svh flex-col items-center justify-center gap-6 bg-background p-6 md:p-10">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_12%_0%,color-mix(in_oklch,var(--primary)_8%,transparent)_0,transparent_36%),radial-gradient(circle_at_100%_0%,color-mix(in_oklch,var(--primary)_6%,transparent)_0,transparent_34%)]" />
      <div className="flex w-full max-w-sm flex-col gap-6">
        <Link
          href="/login"
          aria-label={brand.name}
          className="relative flex self-center"
        >
          <BrandLogo shape="logo" height={38} />
        </Link>
        <div className="relative">{children}</div>
        <Link
          href="/privacy"
          className="relative self-center text-muted-foreground text-sm underline-offset-4 hover:underline"
        >
          Privacy policy
        </Link>
      </div>
    </div>
  );
}
