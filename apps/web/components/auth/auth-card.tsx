import { type ComponentProps, type ReactNode, useId } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../ui/card";
import { Input } from "../ui/input";
import { Label } from "../ui/label";

/** The card of every page about signing in. */
export function AuthCard({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <Card className="border-border/70 bg-card/90 shadow-lg backdrop-blur">
      <CardHeader className="text-center">
        <CardTitle className="text-2xl tracking-tight">{title}</CardTitle>
        <CardDescription className="text-sm">{description}</CardDescription>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

/** On a developer's own computer, where no email arrives anywhere. */
export function LinkInTerminal() {
  return (
    <p>
      This computer sends no emails. The link is in the terminal where{" "}
      <code>npm run dev</code> or <code>npm start</code> runs.
    </p>
  );
}

export const isEmail = (text: string) => /^\S+@\S+\.\S+$/.test(text);

export function Field({
  label,
  problem,
  ...input
}: ComponentProps<typeof Input> & { label: string; problem?: string }) {
  const id = useId();
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
      <Label
        htmlFor={id}
        data-error={problem !== undefined}
        className="data-[error=true]:text-destructive"
      >
        {label}
      </Label>
      <Input
        id={id}
        aria-invalid={problem !== undefined}
        aria-describedby={problem && `${id}-problem`}
        {...input}
      />
      {problem && (
        <p id={`${id}-problem`} className="text-destructive text-sm">
          {problem}
        </p>
      )}
    </div>
  );
}
