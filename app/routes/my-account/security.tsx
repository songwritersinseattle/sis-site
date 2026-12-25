import { useState } from "react";
import { useWhenChanged } from "~/lib/hooks/useWhenChanged";
import { useFetcher, useRevalidator } from "react-router";
import { APIError } from "better-auth";
import { auth } from "~/lib/auth.server";
import { authClient } from "~/lib/auth-client";
import { readDbContext } from "~/lib/db-context";
import { userContext } from "~/lib/auth-context";
import { env } from "~/lib/env";
import { Box } from "~/components/ui/Box";
import { Form, TextField } from "~/components/forms/Forms";
import {
  ClientSubmitButton,
  ClientSubmitForm,
} from "~/components/forms/ClientSubmit";
import { GoogleIcon } from "~/components/icons/GoogleIcon";
import { FacebookIcon } from "~/components/icons/FacebookIcon";
import { AppleIcon } from "~/components/icons/AppleIcon";
import { PasskeyIcon } from "~/components/icons/PasskeyIcon";
import { Button } from "~/components/ui/Button";
import { Route } from "./+types/security";
import { listAccountsOfUser } from "~/lib/repositories/account.server";

// Codes better-auth's /verify-email endpoint appends as ?error=<code> when a
// confirmation link (e.g. from the "change email" flow) can't be honored.
const EMAIL_CHANGE_LINK_ERROR_MESSAGES: Record<string, string> = {
  TOKEN_EXPIRED:
    "That confirmation link has expired. Please request the email change again.",
  INVALID_TOKEN: "That confirmation link is invalid or has already been used.",
  USER_NOT_FOUND: "We couldn't find an account for that confirmation link.",
  INVALID_USER:
    "That confirmation link doesn't match the account you're signed in as.",
};
const DEFAULT_EMAIL_CHANGE_LINK_ERROR_MESSAGE =
  "That confirmation link didn't work. Please try changing your email again.";

export async function loader({ context, request }: Route.LoaderArgs) {
  const db = context.get(readDbContext);
  const user = context.get(userContext)!;

  const accounts = await listAccountsOfUser(db, user.id);
  const googleAccount = accounts.find((a) => a.providerId === "google");
  const facebookAccount = accounts.find((a) => a.providerId === "facebook");
  const appleAccount = accounts.find((a) => a.providerId === "apple");
  const passkeys = await auth.api.listPasskeys({ headers: request.headers });

  const errorCode = new URL(request.url).searchParams.get("error");
  const emailChangeLinkError = errorCode
    ? (EMAIL_CHANGE_LINK_ERROR_MESSAGES[errorCode] ??
      DEFAULT_EMAIL_CHANGE_LINK_ERROR_MESSAGE)
    : null;

  return {
    email: user.email,
    emailChangeLinkError,
    hasPassword: accounts.some((a) => a.providerId === "credential"),
    googleLinkedAt: googleAccount?.createdAt ?? null,
    hasFacebook: Boolean(env.AUTH_FACEBOOK_ID && env.AUTH_FACEBOOK_SECRET),
    facebookLinkedAt: facebookAccount?.createdAt ?? null,
    hasApple: Boolean(env.AUTH_APPLE_ID && env.AUTH_APPLE_SECRET),
    appleLinkedAt: appleAccount?.createdAt ?? null,
    passkeys: passkeys.map((p) => ({
      id: p.id,
      name: p.name,
      createdAt: p.createdAt,
    })),
  };
}

export async function action({ request }: Route.ActionArgs) {
  const formData = await request.formData();
  const actionType = formData.get("_action") as string;

  switch (actionType) {
    case "changeEmail": {
      const newEmail = String(formData.get("newEmail") ?? "");

      try {
        await auth.api.changeEmail({
          headers: request.headers,
          body: { newEmail, callbackURL: "/my-account/security" },
        });
      } catch (e) {
        if (e instanceof APIError) {
          return { emailChangeError: e.message };
        }
        throw e;
      }

      return { emailChangeSuccess: true };
    }

    case "changePassword": {
      const newPassword = String(formData.get("newPassword") ?? "");
      const currentPassword = formData.get("currentPassword");

      try {
        if (currentPassword) {
          await auth.api.changePassword({
            headers: request.headers,
            body: { newPassword, currentPassword: String(currentPassword) },
          });
        } else {
          await auth.api.setPassword({
            headers: request.headers,
            body: { newPassword },
          });
        }
      } catch (e) {
        if (e instanceof APIError) {
          return { error: e.message };
        }
        throw e;
      }

      return { success: true };
    }

    case "deletePasskey": {
      const id = String(formData.get("id") ?? "");

      try {
        await auth.api.deletePasskey({
          headers: request.headers,
          body: { id },
        });
      } catch (e) {
        if (e instanceof APIError) {
          return { passkeyError: e.message };
        }
        throw e;
      }

      return { passkeySuccess: true };
    }

    default:
      throw new Response("Bad Request", { status: 400 });
  }
}

function EmailChangeForm({
  currentEmail,
  linkError,
}: {
  currentEmail: string;
  linkError: string | null;
}) {
  const fetcher = useFetcher<typeof action>();
  const [newEmail, setNewEmail] = useState("");
  const submitting = fetcher.state !== "idle";

  const success = fetcher.data != null && "emailChangeSuccess" in fetcher.data;
  const error =
    fetcher.data != null && "emailChangeError" in fetcher.data
      ? fetcher.data.emailChangeError
      : null;

  useWhenChanged(success, (succeeded) => {
    if (succeeded) setNewEmail("");
  });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    fetcher.submit({ _action: "changeEmail", newEmail }, { method: "post" });
  }

  return (
    <Form onSubmit={handleSubmit}>
      <p className="mb-4">Current email: {currentEmail}</p>

      {linkError && <p className="text-sis-red mb-4">{linkError}</p>}

      <TextField
        name="newEmail"
        label="New email address"
        type="email"
        required
        value={newEmail}
        onChange={(e) => setNewEmail(e.target.value)}
        errors={error ? [error] : null}
      />

      {success && (
        <p className="text-sis-red mb-4">
          Check {currentEmail} for a confirmation link. Your email won&rsquo;t
          change until you confirm.
        </p>
      )}

      <Button type="submit" variant="gold" disabled={submitting || !newEmail}>
        {submitting ? "Sending..." : "Change email"}
      </Button>
    </Form>
  );
}

function PasswordForm({ hasPassword }: { hasPassword: boolean }) {
  const fetcher = useFetcher<typeof action>();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [confirmError, setConfirmError] = useState<string | null>(null);

  const success = fetcher.data && "success" in fetcher.data;
  const error =
    fetcher.data && "error" in fetcher.data ? fetcher.data.error : null;
  const submitting = fetcher.state !== "idle";

  useWhenChanged(success, (succeeded) => {
    if (succeeded) {
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    }
  });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setConfirmError(null);

    if (newPassword !== confirmPassword) {
      setConfirmError("Passwords do not match.");
      return;
    }

    fetcher.submit(
      {
        _action: "changePassword",
        newPassword,
        ...(hasPassword ? { currentPassword } : {}),
      },
      { method: "post" },
    );
  }

  return (
    <ClientSubmitForm onSubmit={handleSubmit}>
      {hasPassword && (
        <TextField
          name="currentPassword"
          label="Current password"
          type="password"
          required
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
        />
      )}

      <TextField
        name="newPassword"
        label="New password"
        type="password"
        required
        value={newPassword}
        onChange={(e) => setNewPassword(e.target.value)}
        errors={error ? [error] : null}
      />

      <TextField
        name="confirmPassword"
        label="Confirm new password"
        type="password"
        required
        value={confirmPassword}
        onChange={(e) => setConfirmPassword(e.target.value)}
        errors={confirmError ? [confirmError] : null}
      />

      {success && <p className="text-sis-red mb-4">Password updated.</p>}

      <ClientSubmitButton variant="gold" disabled={submitting}>
        {submitting
          ? "Saving..."
          : hasPassword
            ? "Change password"
            : "Set password"}
      </ClientSubmitButton>
    </ClientSubmitForm>
  );
}

function linkSocialAccount(provider: "google" | "facebook" | "apple") {
  authClient.linkSocial({
    provider,
    callbackURL: "/my-account/security",
  });
}

function SocialAccountSection({
  provider,
  providerName,
  icon,
  linkedAt,
}: {
  provider: "google" | "facebook" | "apple";
  providerName: string;
  icon: React.ReactNode;
  linkedAt: string | number | Date | null;
}) {
  if (linkedAt) {
    return (
      <div className="prose">
        Connected since {new Date(linkedAt).toLocaleDateString()}
      </div>
    );
  }

  return (
    <>
      <div className="prose mb-4">
        You haven&rsquo;t linked a {providerName} account yet.
      </div>

      <button
        onClick={() => linkSocialAccount(provider)}
        className="bg-white border-gray-400 border-2 px-4 py-2 rounded-2xl hover:bg-gray-100 hover:cursor-pointer inline-flex items-center gap-2"
      >
        {icon}
        Link {providerName} account
      </button>
    </>
  );
}

function AddPasskeyButton() {
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const revalidator = useRevalidator();

  async function handleAddPasskey() {
    setError(null);
    setAdding(true);
    const { error } = await authClient.passkey.addPasskey();
    setAdding(false);

    if (error) {
      setError(error.message ?? "Something went wrong. Please try again.");
      return;
    }

    // fetcher.load(".") would only populate a fetcher's own .data, not this
    // route's loaderData — revalidate() is what actually re-runs the loader
    // and updates what PasskeysSection renders below.
    revalidator.revalidate();
  }

  return (
    <>
      <Button
        variant="gold"
        onClick={handleAddPasskey}
        disabled={adding}
        type="button"
        className="inline-flex items-center gap-2"
      >
        <PasskeyIcon />
        {adding ? "Adding..." : "Add a passkey"}
      </Button>
      {error && <p className="text-sis-red mt-2">{error}</p>}
    </>
  );
}

function PasskeysSection({
  passkeys,
}: {
  passkeys: {
    id: string;
    name?: string | null;
    createdAt: string | number | Date;
  }[];
}) {
  const fetcher = useFetcher<typeof action>();

  const error =
    fetcher.data && "passkeyError" in fetcher.data
      ? fetcher.data.passkeyError
      : null;

  function handleDelete(id: string) {
    fetcher.submit({ _action: "deletePasskey", id }, { method: "post" });
  }

  return (
    <>
      {passkeys.length > 0 && (
        <ul className="prose mb-4">
          {passkeys.map((passkey) => (
            <li key={passkey.id} className="flex items-center gap-3">
              <span>
                {passkey.name ?? "Passkey"} &ndash; added{" "}
                {new Date(passkey.createdAt).toLocaleDateString()}
              </span>
              <button
                onClick={() => handleDelete(passkey.id)}
                className="text-sis-red hover:underline hover:cursor-pointer"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      {error && <p className="text-sis-red mb-4">{error}</p>}

      <AddPasskeyButton />
    </>
  );
}

export default function MyAccountSecurity({
  loaderData,
}: Route.ComponentProps) {
  const {
    email,
    emailChangeLinkError,
    hasPassword,
    googleLinkedAt,
    hasFacebook,
    facebookLinkedAt,
    hasApple,
    appleLinkedAt,
    passkeys,
  } = loaderData;

  return (
    <>
      <div className="prose prose-lg prose-sis-red prose-headings:font-serif mb-6">
        <h2>Security</h2>
      </div>

      <Box className="mb-6">
        <div className="prose prose-headings:font-serif mb-4">
          <h3>Change email</h3>
        </div>

        <EmailChangeForm
          currentEmail={email}
          linkError={emailChangeLinkError}
        />
      </Box>

      <Box className="mb-6">
        <div className="prose prose-headings:font-serif mb-4">
          <h3>{hasPassword ? "Change password" : "Set a password"}</h3>
        </div>

        <PasswordForm hasPassword={hasPassword} />
      </Box>

      <Box className="mb-6">
        <div className="prose prose-headings:font-serif mb-4">
          <h3>Google account</h3>
        </div>

        <SocialAccountSection
          provider="google"
          providerName="Google"
          icon={<GoogleIcon />}
          linkedAt={googleLinkedAt}
        />
      </Box>

      {hasFacebook && (
        <Box className="mb-6">
          <div className="prose prose-headings:font-serif mb-4">
            <h3>Facebook account</h3>
          </div>

          <SocialAccountSection
            provider="facebook"
            providerName="Facebook"
            icon={<FacebookIcon />}
            linkedAt={facebookLinkedAt}
          />
        </Box>
      )}

      {hasApple && (
        <Box className="mb-6">
          <div className="prose prose-headings:font-serif mb-4">
            <h3>Apple account</h3>
          </div>

          <SocialAccountSection
            provider="apple"
            providerName="Apple"
            icon={<AppleIcon />}
            linkedAt={appleLinkedAt}
          />
        </Box>
      )}

      <Box>
        <div className="prose prose-headings:font-serif mb-4">
          <h3>Passkeys</h3>
        </div>

        <PasskeysSection passkeys={passkeys} />
      </Box>
    </>
  );
}
