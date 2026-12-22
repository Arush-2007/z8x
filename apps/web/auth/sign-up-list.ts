/** Whether `SIGN_UP_EMAILS` lets this address sign up. Missing means nobody. */
export function maySignUp(email: string, list = ""): boolean {
  const allowed = list
    .toLowerCase()
    .split(/[\s,;]+/)
    .filter(Boolean);
  return allowed.includes("*") || allowed.includes(email.trim().toLowerCase());
}
