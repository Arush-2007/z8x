import type { Metadata } from "next";
import type { ReactNode } from "react";
import { brand } from "../brand";
import { ThemeProvider } from "../components/theme-provider";
import { Toasts } from "../components/toasts";
import "./globals.css";

export const metadata: Metadata = {
  title: brand.name,
  description: `${brand.name} automation workspace`,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The theme is set on <html> before React starts, so the two may differ.
    <html lang="en" suppressHydrationWarning>
      <body className="antialiased">
        <ThemeProvider>
          {children}
          <Toasts />
        </ThemeProvider>
      </body>
    </html>
  );
}
