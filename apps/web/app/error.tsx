"use client";

import { ProblemPage } from "../components/problem-page";
import { Button } from "../components/ui/button";

/** The server's log has the reason. Next.js hides it from the browser. */
export default function ErrorPage({ retry }: { retry: () => void }) {
  return (
    <ProblemPage
      label={<span className="text-destructive">Something went wrong</span>}
      title="We couldn't load this page"
      text="An unexpected error occurred. Try again or return home."
    >
      <Button onClick={retry}>Try again</Button>
      <Button variant="outline" asChild>
        <a href="/workflows">Go to workflows</a>
      </Button>
    </ProblemPage>
  );
}
