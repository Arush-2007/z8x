import { areEmailsShown } from "@z8x/adapters/resend";
import { providerNames } from "../../../auth/providers";
import { AuthForm } from "../../../components/auth/auth-form";
import { SignInMessage } from "../../../components/auth/sign-in-message";

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { error, message } = await searchParams;
  return (
    <>
      <SignInMessage
        error={error && String(error)}
        message={message && String(message)}
      />
      <AuthForm
        kind="login"
        providers={providerNames(process.env)}
        areEmailsShown={areEmailsShown(process.env)}
      />
    </>
  );
}
