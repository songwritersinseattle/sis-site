import type { Env } from "~/lib/env";

// Every field gets a safe dummy value so importing any module that reads
// `env` — even transitively, several layers deep — never crashes and never
// depends on a developer's local .env file (which is exactly what let a
// missing per-file `vi.mock("~/lib/env", ...)` go unnoticed locally while
// failing in CI). Tests that care about a specific value mutate the
// exported `env` object directly (e.g. `env.TURNSTILE_SITE_KEY = "..."`);
// resetEnv() — called globally in vitest.setup.ts before every test —
// restores these defaults so overrides never leak between tests.
const defaults: Env = {
  DATABASE_URL: "postgres://test:test@localhost:5432/test",
  AUTH_GOOGLE_ID: "test-google-client-id",
  AUTH_GOOGLE_SECRET: "test-google-client-secret",
  BETTER_AUTH_SECRET: "test-better-auth-secret",
  AUTH_FACEBOOK_ID: undefined,
  AUTH_FACEBOOK_SECRET: undefined,
  AUTH_APPLE_ID: undefined,
  AUTH_APPLE_SECRET: undefined,
  AUTH_RP_ID: undefined,
  SES_CONFIGURATION_SET_NAME: undefined,
  STRIPE_SECRET_KEY: undefined,
  STRIPE_PUBLISHABLE_KEY: undefined,
  STRIPE_WEBHOOK_SECRET: undefined,
  SMTP_URL: undefined,
  EMAIL_OVERRIDE_RECIPIENT: undefined,
  YOUTUBE_API_KEY: undefined,
  TURNSTILE_SITE_KEY: undefined,
  TURNSTILE_SECRET_KEY: undefined,
  LISTMONK_URL: undefined,
  LISTMONK_API_USER: undefined,
  LISTMONK_API_KEY: undefined,
  LISTMONK_LIST_ID: undefined,
  NODE_ENV: "test",
  AWS_S3_BUCKET: "test-bucket",
  AWS_REGION: "us-east-1",
  JOB_ADAPTER: "test",
  SENTRY_DSN: undefined,
  SENTRY_DEBUG_LOGGING: undefined,
  AWS_LAMBDA_FUNCTION_NAME: undefined,
};

/** Test double for ~/lib/env — see vitest.config.ts's resolve.alias. */
export const env: Env = { ...defaults };

/** Call in a global beforeEach (see vitest.setup.ts) to undo per-test overrides. */
export function resetEnv() {
  Object.assign(env, defaults);
}

/**
 * Temporarily overrides env.JOB_ADAPTER for the duration of `fn`, restoring
 * the previous value afterward even if `fn` throws — for a test that
 * specifically wants to exercise a job's real "async"/"sqs" behavior rather
 * than the "test" adapter's default no-op. Same need Rails'
 * ActiveJob::TestHelper#perform_enqueued_jobs { ... } block serves.
 */
export async function withJobAdapter<T>(
  adapter: Env["JOB_ADAPTER"],
  fn: () => T | Promise<T>,
): Promise<T> {
  const previous = env.JOB_ADAPTER;
  env.JOB_ADAPTER = adapter;
  try {
    return await fn();
  } finally {
    env.JOB_ADAPTER = previous;
  }
}
