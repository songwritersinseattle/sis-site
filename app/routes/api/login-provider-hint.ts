import { readDbContext } from "~/lib/db-context";
import { Route } from "./+types/login-provider-hint";
import { findPasskeyOfUser } from "~/lib/repositories/passkey.server";
import { findUserByEmail } from "~/lib/repositories/user.server";
import { listAccountsOfUser } from "~/lib/repositories/account.server";

// Backs the "this email is registered via Google" hint on a failed
// email/password login (#253). Only ever reveals a provider name for an
// account that has no password set — an account with both a password and a
// social login gets no hint, since "invalid credentials" there really does
// just mean a wrong password. This still tells an attacker an email is
// registered (and its provider) when it returns non-null, but nothing more
// than that — a null result is ambiguous between "no such account" and
// "account has a password" or "unrecognized provider". "unclaimed" means the
// account exists but has no sign-in method of any kind yet.
export async function loader({ request, context }: Route.LoaderArgs) {
  const db = context.get(readDbContext);
  const email = new URL(request.url).searchParams.get("email");
  if (!email) {
    return Response.json({ provider: null });
  }

  const matchedUser = await findUserByEmail(db, email);
  if (!matchedUser) {
    return Response.json({ provider: null });
  }

  const accounts = await listAccountsOfUser(db, matchedUser.id);
  if (accounts.some((a) => a.providerId === "credential")) {
    return Response.json({ provider: null });
  }

  const socialProviderIds = new Set(["google", "facebook", "apple"]);
  const socialAccount = accounts.find((a) =>
    socialProviderIds.has(a.providerId),
  );
  if (socialAccount)
    return Response.json({ provider: socialAccount.providerId });

  // No password and no social login at all: an account created for someone
  // (e.g. a placeholder for a legacy guest registration, #349) that nobody
  // has signed into yet. "Invalid credentials" would be a dead end for its
  // owner, who needs to set a password rather than retype one.
  const passkeys = await findPasskeyOfUser(db, matchedUser.id);
  if (accounts.length === 0 && !passkeys) {
    return Response.json({ provider: "unclaimed" });
  }

  return Response.json({ provider: null });
}
