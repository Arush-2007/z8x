import { providerNames } from "../../../auth/providers";
import { AuthForm } from "../../../components/auth/auth-form";
import { SignInProblem } from "../../../components/auth/sign-in-problem";

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { error } = await searchParams;
  return (
    <>
      {error && <SignInProblem code={String(error)} />}
      <AuthForm kind="login" providers={providerNames(process.env)} />
    </>
  );
}
