"use client";

import type { Provider } from "../../auth/providers";
import { authRequest } from "../../auth/request";
import { Logo } from "../logo";
import { toast } from "../toast";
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
          <Logo src={`/logos/${provider}.svg`} size={20} />
          Continue with {labels[provider]}
        </Button>
      ))}
    </div>
  );
}
