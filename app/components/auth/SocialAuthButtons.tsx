import type { ReactNode } from "react";
import { authClient } from "~/lib/auth-client";
import { GoogleIcon } from "~/components/icons/GoogleIcon";
import { FacebookIcon } from "~/components/icons/FacebookIcon";
import { AppleIcon } from "~/components/icons/AppleIcon";

type Provider = "google" | "facebook" | "apple";

const SOCIAL_BUTTON_CLASS =
  "bg-white border-gray-400 border-2 px-4 py-2 rounded-2xl hover:bg-gray-100 hover:cursor-pointer inline-flex items-center gap-2";

async function socialButtonClicked(provider: Provider, callbackURL: string) {
  await authClient.signIn.social({ provider, callbackURL });
}

type Props = {
  hasFacebook: boolean;
  hasApple: boolean;
  callbackURL: string;
  /** e.g. "Log in" or "Sign up" — rendered as "{actionLabel} with Google" */
  actionLabel: string;
  /** Additional buttons (e.g. passkey) rendered in the same button stack. */
  children?: ReactNode;
};

export function SocialAuthButtons({
  hasFacebook,
  hasApple,
  callbackURL,
  actionLabel,
  children,
}: Props) {
  return (
    <div className="flex flex-col gap-3 items-start">
      <button
        onClick={() => socialButtonClicked("google", callbackURL)}
        className={SOCIAL_BUTTON_CLASS}
      >
        <GoogleIcon />
        {actionLabel} with Google
      </button>

      {hasFacebook && (
        <button
          onClick={() => socialButtonClicked("facebook", callbackURL)}
          className={SOCIAL_BUTTON_CLASS}
        >
          <FacebookIcon />
          {actionLabel} with Facebook
        </button>
      )}

      {hasApple && (
        <button
          onClick={() => socialButtonClicked("apple", callbackURL)}
          className={SOCIAL_BUTTON_CLASS}
        >
          <AppleIcon />
          {actionLabel} with Apple
        </button>
      )}

      {children}
    </div>
  );
}
