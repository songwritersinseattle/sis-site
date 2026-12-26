import type { authClient as realAuthClient } from "~/lib/auth-client";
import { vi } from "vitest";

type SignIn = typeof realAuthClient.signIn;

/**
 * Stands in for ~/lib/auth-client (aliased in vitest.config.ts). The real
 * client builds its methods on the fly, so they can't be spied on. Reset before
 * each test; add a method here when a test needs one.
 */
export const authClient = {
  signIn: {
    email: vi.fn<SignIn["email"]>(),
    social: vi.fn<SignIn["social"]>(),
    passkey: vi.fn<SignIn["passkey"]>(),
  },
};

export function resetAuthClient() {
  for (const method of Object.values(authClient.signIn)) method.mockReset();
}
