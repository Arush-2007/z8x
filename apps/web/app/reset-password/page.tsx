import { AuthLayout } from "../../components/auth/auth-layout";
import { ResetPasswordForm } from "../../components/auth/reset-password-form";

/**
 * The link in the email ends here. Unlike the login page, it opens for people who
 * are signed in too: those who use Google can add a password.
 */
export default async function ResetPasswordPage({
  searchParams,
}: PageProps<"/reset-password">) {
  const { token, error } = await searchParams;
  return (
    <AuthLayout>
      <ResetPasswordForm
        token={typeof token === "string" && !error ? token : null}
      />
    </AuthLayout>
  );
}
