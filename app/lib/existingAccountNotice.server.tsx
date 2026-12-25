import { sendTemplatedMail } from "~/emails/send";
import { ExistingAccount } from "~/emails/templates/ExistingAccount.server";
import { mailTransport } from "~/lib/mail.server";

const DEFAULT_ORIGIN = "https://www.songwritersinseattle.com";

/**
 * better-auth's `emailAndPassword.onExistingUserSignUp` hook. With
 * requireEmailVerification on, a sign-up for an address that already has an
 * account gets the same generic "check your email" response as a brand-new
 * one (so it can't be used to probe which emails are registered) — but sends
 * nothing, leaving the person waiting for a verification email that never
 * comes. This sends the existing account's owner a pointer to log in or set
 * a password instead (#349: placeholder accounts for legacy guest
 * registrations make this an expected path, not an edge case).
 */
export async function sendExistingAccountNotice(
  email: string,
  origin: string = DEFAULT_ORIGIN,
): Promise<void> {
  await sendTemplatedMail({
    transport: mailTransport,
    to: email,
    subject: "You already have an account on songwritersinseattle.com",
    element: (
      <ExistingAccount
        signInUrl={`${origin}/login`}
        resetPasswordUrl={`${origin}/forgot-password`}
      />
    ),
  });
}
