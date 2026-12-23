/**
 * Calls one of Better Auth's addresses from the browser. They limit how often a
 * password may be tried, which a server action would not.
 */
export async function authRequest(
  path:
    | "/sign-in/email"
    | "/sign-up/email"
    | "/sign-in/social"
    | "/sign-out"
    | "/send-verification-email"
    | "/request-password-reset"
    | "/reset-password"
    | "/update-user"
    | "/change-password"
    | "/change-email",
  body: Record<string, string | boolean> = {},
): Promise<{ url?: string; problem?: string; code?: string }> {
  try {
    const response = await fetch(`/api/auth${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const answer = await response.json().catch(() => null);
    if (response.ok) return { url: answer?.url };
    return {
      problem: answer?.message || "Something went wrong. Please try again.",
      code: answer?.code,
    };
  } catch {
    return {
      problem:
        "The server could not be reached. Check your connection and try again.",
    };
  }
}
