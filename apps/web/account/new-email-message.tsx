"use client";

import { useEffect } from "react";
import { toast } from "../components/toast";

const OPTIONS = { id: "new-email", duration: 10_000 };

/** Says what a link in an email about a new address did. */
export function NewEmailMessage({
  result,
}: {
  result: "changed" | "approved" | "failed";
}) {
  useEffect(() => {
    if (result === "changed") {
      toast.success("Your email address is changed", OPTIONS);
    } else if (result === "approved") {
      toast.info(
        "Approved. Now open the link that we sent to the new address.",
        OPTIONS,
      );
    } else {
      toast.error(
        "This link does not work any more. Ask for the change again.",
        OPTIONS,
      );
    }
  }, [result]);
  return null;
}
