"use client";

import Image from "next/image";
import { toast } from "sonner";
import type { Provider } from "../../auth/providers";
import { authRequest } from "../../auth/request";
import { Button } from "../ui/button";

const labels: Record<Provider, string> = { github: "GitHub", google: "Google" };

export function SocialSignIn({
  providers,
  disabled,
}: {
  providers: Provider[];
  disabled: boolean;
}) {
  if (providers.length === 0) return null;

  const signIn = async (provider: Provider) => {
    const { url, problem } = await authRequest("/sign-in/social", {
      provider,
      callbackURL: "/workflows",
      errorCallbackURL: "/login",
    });
    if (url) window.location.assign(url);
    else toast.error(problem ?? "Sign-in failed. Please try again.");
  };

  return (
    <div className="flex flex-col gap-3">
      {providers.map((provider) => (
        <Button
          key={provider}
          onClick={() => signIn(provider)}
          variant="outline"
          className="h-10 w-full rounded-xl"
          type="button"
          disabled={disabled}
        >
          <Image
            alt=""
            src={`/logos/${provider}.svg`}
            width={20}
            height={20}
            unoptimized
          />
          Continue with {labels[provider]}
        </Button>
      ))}
    </div>
  );
}
