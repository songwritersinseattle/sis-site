/**
 * Every setting the app reads. `env.ts` validates against this, and `sst.config.ts` creates the secrets and environment
 * from it, so this file must import nothing from the app. See agent-docs/environment-variables.md.
 */
import { defineConfig, deployed, secret, variable } from "@ballast-js/config";
import { z } from "zod";

export const manifest = defineConfig({
  DATABASE_URL: secret(),
  AUTH_GOOGLE_ID: secret(),
  AUTH_GOOGLE_SECRET: secret(),
  // Facebook and Apple sign-in (#253) are optional until OAuth apps are
  // registered with each provider — see agent-docs/environment-variables.md.
  AUTH_FACEBOOK_ID: secret().optional(),
  AUTH_FACEBOOK_SECRET: secret().optional(),
  AUTH_APPLE_ID: secret().optional(),
  AUTH_APPLE_SECRET: secret().optional(),
  // Passkey relying-party ID (#253) — must be the exact hostname passkeys
  // are registered against (e.g. "www.songwritersinseattle.com"). Optional
  // so it falls back to Better Auth's "localhost" default in local dev.
  AUTH_RP_ID: variable().optional(),
  BETTER_AUTH_SECRET: secret(),
  STRIPE_SECRET_KEY: secret().optionalLocally(),
  STRIPE_PUBLISHABLE_KEY: secret().optionalLocally(),
  STRIPE_WEBHOOK_SECRET: secret().optionalLocally(),
  SMTP_URL: variable().optional(),
  EMAIL_OVERRIDE_RECIPIENT: variable().optional(),
  // SES configuration set with click/open tracking off (sis-infra's ses.tf)
  // — optional until it's deployed there and set via `sst secret set`. See
  // @ballast-js/mail.
  SES_CONFIGURATION_SET_NAME: secret().optional(),
  YOUTUBE_API_KEY: secret().optionalLocally(),
  TURNSTILE_SITE_KEY: secret().optionalLocally(),
  TURNSTILE_SECRET_KEY: secret().optionalLocally(),
  // Self-hosted Listmonk instance (#58) — optional until an API user/token
  // has been created in its admin UI and a mailing list exists there. See
  // ~/lib/listmonk.server.ts.
  LISTMONK_URL: secret().optional(),
  LISTMONK_API_USER: secret().optional(),
  LISTMONK_API_KEY: secret().optional(),
  LISTMONK_LIST_ID: secret().optional(),
  NODE_ENV: variable(z.enum(["development", "production", "test"])).optional(),
  AWS_S3_BUCKET: deployed(),
  AWS_REGION: variable(),
  // Explicit, required per-environment selection of how defineJob.ts's
  // .perform() runs a job — mirrors Rails' own
  // `config.active_job.queue_adapter`, which is likewise a first-class
  // setting in each environment file rather than inferred from ambient
  // signals. No default on purpose: forgetting to set this should fail
  // loudly (the app won't boot) rather than silently behaving like some
  // other environment.
  //   "async" - run the job immediately, in-process, fire-and-forget (local dev)
  //   "test"  - no-op; a test that wants the real job shape calls
  //             job.handler() directly, or selects another adapter
  //   "sqs"   - enqueue for real, onto the queue the sqsJobs() plugin creates
  //             (deployed stages)
  JOB_ADAPTER: deployed(z.enum(["async", "test", "sqs"])),
  // These two are SST secrets too, but passed as plain variables: app/sentry.lambda.ts reads them straight from the
  // environment.
  SENTRY_DSN: deployed().optionalLocally(),
  SENTRY_DEBUG_LOGGING: deployed().optionalLocally(),
  // Set by the Lambda runtime itself (never configured by us); used to
  // detect "are we actually running in Lambda" vs. a local `yarn build`.
  AWS_LAMBDA_FUNCTION_NAME: variable().optional(),
});
