import { fakeAuth } from "@ballast-js/auth/testing";
import { env } from "~/lib/env";

/**
 * Stands in for ~/lib/auth.server (aliased in vitest.config.ts). `auth.signIn()`
 * gives a request a session; every other `auth.api` method and `auth.handler`
 * rejects until a test gives it a result. Reset before each test.
 */
export const auth = fakeAuth<typeof import("~/lib/auth.server").auth>({
  secret: env.BETTER_AUTH_SECRET,
});
