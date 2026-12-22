import { providerNames } from "../../../auth/providers";
import { AuthForm } from "../../../components/auth/auth-form";

export default function SignUpPage() {
  return <AuthForm kind="signup" providers={providerNames(process.env)} />;
}
