import Link from "next/link";
import { ProblemPage } from "../components/problem-page";
import { Button } from "../components/ui/button";

export default function NotFound() {
  return (
    <ProblemPage
      label="404"
      title="Page not found"
      text="The page you are looking for does not exist or was moved."
    >
      <Button asChild>
        <Link href="/workflows">Back to workflows</Link>
      </Button>
    </ProblemPage>
  );
}
