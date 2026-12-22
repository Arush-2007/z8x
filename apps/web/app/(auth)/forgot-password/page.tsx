import { areEmailsShown } from "@z8x/adapters/resend";
import { ForgotPasswordForm } from "../../../components/auth/forgot-password-form";

export default function ForgotPasswordPage() {
  return <ForgotPasswordForm areEmailsShown={areEmailsShown(process.env)} />;
}
