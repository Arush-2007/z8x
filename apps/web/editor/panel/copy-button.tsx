"use client";

import { CheckIcon, CopyIcon } from "lucide-react";
import { type ComponentProps, useEffect, useState } from "react";
import { toast } from "../../components/toast";
import { Button } from "../../components/ui/button";
import { cn } from "../../lib/utils";

const CONFIRM_MS = 1_500;

/** Copies a text, and shows a tick for a moment. */
export function CopyButton({
  value,
  label,
  copied: message,
  ...props
}: {
  value: string;
  label: string;
  /** Said when it worked. */
  copied: string;
} & Pick<ComponentProps<typeof Button>, "size" | "variant">) {
  const [isCopied, setIsCopied] = useState(false);
  useEffect(() => {
    if (!isCopied) return;
    const timer = setTimeout(() => setIsCopied(false), CONFIRM_MS);
    return () => clearTimeout(timer);
  }, [isCopied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setIsCopied(true);
      toast.success(message);
    } catch {
      toast.error("Couldn't copy — your browser blocked clipboard access.");
    }
  };
  const Icon = isCopied ? CheckIcon : CopyIcon;
  return (
    <Button type="button" aria-label={label} onClick={copy} {...props}>
      <Icon className={cn("size-4", isCopied && "text-emerald-500")} />
      {props.size === "icon" ? null : label}
    </Button>
  );
}
