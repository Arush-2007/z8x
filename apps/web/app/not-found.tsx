import { ProblemPage } from "../components/problem-page";
import { Button } from "../components/ui/button";

/** Every page loads this one too. A plain link keeps them 4 kB smaller. */
export default function NotFound() {
  return (
    <ProblemPage
      label="404"
      title="Page not found"
      text="The page you are looking for does not exist or was moved."
    >
      <Button asChild>
        <a href="/workflows">Back to workflows</a>
      </Button>
    </ProblemPage>
  );
}
