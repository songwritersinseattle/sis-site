// oxlint-disable-next-line typescript/triple-slash-reference
/// <reference path="./.sst/platform/config.d.ts" />

export default $config({
  app(input) {
    return {
      name: "sis-site",
      removal: input?.stage === "production" ? "retain" : "remove",
      protect: ["production"].includes(input?.stage),
      home: "aws",
      providers: {
        cloudflare: "6.15.0",
        // Pins the default AWS provider's region explicitly — used only by
        // SST's own home/bootstrap resolution (where it stores this app's
        // Pulumi state and `sst secret set` values) and has never been used
        // for any actual application resource: every resource declared
        // below already passes its own explicit `{ provider: uswest2 }`
        // (see the `uswest2` provider below), so this can't move where
        // anything is actually deployed.
        //
        // Without this, the default region falls back to whatever the
        // ambient environment resolves to when an `sst`/`aws` CLI command
        // runs — normally us-east-1 (matching CI's
        // `configure-aws-credentials` step and this app's real, existing
        // bootstrap/secrets store), but local dev's .env also sets
        // AWS_REGION=us-west-2 for the app's own S3/SQS/SES clients (all of
        // which need to match wherever the app's Lambda actually runs), and
        // the sst CLI reads that same .env directly — so a bare local `sst
        // deploy`/`sst secret ...` would silently look in a different,
        // unrelated (and mostly empty) us-west-2 bootstrap instead, failing
        // with SecretMissingError for every secret. Pinning it here removes
        // that footgun for good, for every environment, without requiring
        // anyone to remember an override.
        aws: { region: "us-east-1" },
      },
    };
  },
  async run() {
    const COPY_FILES = [
      {
        from: "drizzle",
        to: "./drizzle",
      },
    ];

    const uswest2 = new aws.Provider("uswest2", { region: "us-west-2" });

    // The other secrets come from the app's manifest, further down. This one is also given to the browser build.
    const sentryDsn = new sst.Secret("SENTRY_DSN");

    const uploadsBucket = new sst.aws.Bucket(
      "Uploads",
      {
        access: "public",
        cors: {
          allowMethods: ["PUT"],
          // Content-Disposition is what CMS file uploads sign (api/content-files)
          allowHeaders: ["Content-Type", "Content-Disposition"],
          allowOrigins:
            $app.stage === "production"
              ? ["https://www.songwritersinseattle.com"]
              : $app.stage === "staging"
                ? // Local dev's own .env points AWS_S3_BUCKET at this same
                  // staging bucket (there's no per-developer bucket, and
                  // this one is the only one whose public URLs are
                  // reachable from a browser during local testing) — so
                  // its uploader (directUpload.ts's presigned PUT)
                  // needs the dev server's own origin allowed here too,
                  // not just the deployed staging domain.
                  [
                    "https://staging.songwritersinseattle.com",
                    "http://localhost:5173",
                  ]
                : ["*"],
          maxAge: "3000 seconds",
        },
      },
      { provider: uswest2 },
    );

    // Secrets that sis-infra creates, and writes to SSM (its ssm.tf), so that rotating one there needs only a deploy
    // here. They're read at deploy time. Other stages have no parameters, and use `sst secret set` as usual.
    const fromSsm = (name: string) =>
      aws.ssm.getParameterOutput(
        { name: `/sis-site/${$app.stage}/${name}`, withDecryption: true },
        { provider: uswest2 },
      ).value;

    // What every sis-site Lambda boots with (the web app, the jobs dispatcher, the scheduled sweeps, the migrator):
    // the app's full set of settings and secrets, not a per-function subset. Each of them runs app code that imports
    // ~/lib/env, which validates all of it at load, and a Lambda that gets only what it "currently uses" just breaks the
    // day its code reaches a module that wants another one. The same goes for IAM and links: one shared set for every
    // function (sstAppInfra applies it), not a block per function. See agent-docs/decisions.md. Which secrets and
    // variables there are comes from app/lib/envManifest.ts, the manifest the app validates against.
    const { sstAppInfra } = await import("@ballast-js/app/sst");
    const { default: config } = await import("./ballast.config");
    const { viewerIpInjection, webConcurrencyLimits } =
      await import("./infra/webProtection");
    await sstAppInfra({
      config,
      values: {
        // Deployed stages queue jobs for real (app/jobs/defineJob.ts)
        JOB_ADAPTER: "sqs",
        // Lambda doesn't set this, and without it React runs its development build and Better Auth turns rate
        // limiting off. Not under `sst dev`, where the web command is the Vite dev server.
        ...($dev ? {} : { NODE_ENV: "production" }),
        SENTRY_DSN: sentryDsn.value,
        SENTRY_DEBUG_LOGGING: new sst.Secret("SENTRY_DEBUG_LOGGING").value,
        AWS_S3_BUCKET: uploadsBucket.name,
        ...(["production", "staging"].includes($app.stage)
          ? {
              BETTER_AUTH_SECRET: fromSsm("BETTER_AUTH_SECRET"),
              DATABASE_URL: fromSsm("DATABASE_URL"),
              STRIPE_WEBHOOK_SECRET: fromSsm("STRIPE_WEBHOOK_SECRET"),
            }
          : {}),
        ...($app.stage === "production"
          ? { TURNSTILE_SECRET_KEY: fromSsm("TURNSTILE_SECRET_KEY") }
          : {}),
        ...($app.stage === "staging"
          ? { EMAIL_OVERRIDE_RECIPIENT: "natbudin@gmail.com" }
          : {}),
      },
      // Read, write and delete in the uploads bucket (member uploads, cached avatars; see app/lib/storage.server.ts)
      links: [uploadsBucket],
      opts: { provider: uswest2 },
      // What ballast.config.ts's plugins create, where it depends on the stage or on how big a function should be.
      //
      // Every background job in this app (app/jobs/*) shares this one queue, dispatched by name (the sqsJobs() plugin, in ballast.config.ts):
      // this app's answer to "what would ActiveJob look like in this stack" (see app/jobs/defineJob.ts). A shared
      // visibilityTimeout works for all of them, a per-message DelaySeconds (a job's delaySeconds) replaces a
      // queue-level delay, and a shared DLQ still shows which job failed (its message body carries {jobName, payload}).
      // Named "Jobs" (the default), not e.g. "BackgroundJobs": SST derives the subscriber Lambda's role, log-group and
      // function names by appending to it, and once the combined name gets too long SST's prefixName() drops the
      // "sis-site-production-" prefix entirely, which broke the sis-infra deploy role's IAM policy, scoped to
      // resources matching "sis-site-production-*".
      //
      // Creates JobsDLQ, Jobs (visibility timeout 6x the consumer's timeout) and, for the real stages, the
      // JobsDlqNotEmpty alarm. It notifies the sis-site-alerts SNS topic (owned by sis-infra, alerts.tf) by ARN; a
      // personal `sst dev` stage gets no alarm.
      //
      // The scheduled sweeps are registered in app/handlers/sweeps.ts, each with its schedule, and each is built with
      // defineSweep (app/handlers/defineSweep.ts) in a handler file of the same name, so adding one needs no edit here
      // (agent-docs/sweeps.md). Not gated to production: they're correctness behavior in every stage.
      pluginOptions: {
        jobs: {
          // Each consumer holds up to 3 database connections (app/lib/db), of the RDS instance that web and staging share
          maximumConsumers: 5,
          alarmTopicArn: ["production", "staging"].includes($app.stage)
            ? $interpolate`arn:aws:sns:us-west-2:${aws.getCallerIdentityOutput({}, { provider: uswest2 }).accountId}:sis-site-alerts`
            : undefined,
          // Decoding a large photo to resize it needs far more than the email jobs this started out with
          function: { memory: "1024 MB" },
        },
        sweeps: { function: { timeout: "1 minute", memory: "256 MB" } },
      },
      web: {
        name: "sis-site",
        args: {
          buildCommand: "yarn build",
          // Without this, files/routes dropped from the build (e.g. a page that
          // was once prerendered) linger in the bucket and CloudFront's KV
          // routing forever, serving stale content for that exact path even
          // after the code no longer produces it — bit us with a stale
          // /events.data (see cfe7979, and the staging incident it recurred as).
          assets: { purge: true },
          edge: { viewerRequest: { injection: viewerIpInjection } },
          domain:
            $app.stage === "production"
              ? {
                  name: "www.songwritersinseattle.com",
                  dns: sst.cloudflare.dns(),
                  redirects: [
                    "songwritersinseattle.com",
                    "songwritersinseattle.org",
                    "www.songwritersinseattle.org",
                  ],
                }
              : $app.stage === "staging"
                ? {
                    name: "staging.songwritersinseattle.com",
                    dns: sst.cloudflare.dns(),
                  }
                : undefined,
          environment: {
            // Passkey relying-party ID must be the exact hostname passkeys are
            // registered against — derived from the same per-stage domain
            // used above, not a secret since it's not sensitive.
            AUTH_RP_ID:
              $app.stage === "production"
                ? "www.songwritersinseattle.com"
                : $app.stage === "staging"
                  ? "staging.songwritersinseattle.com"
                  : "",
          },
          server: {
            runtime: "nodejs24.x",
            architecture: "arm64",
            // One full vCPU. A cold container's startup used all the CPU it had
            // (~87% of wall-clock time) at 1024 MB.
            memory: "1769 MB",
            timeout: "20 seconds",
          },
        },
        copyFiles: COPY_FILES,
        // SST re-bundles the server build into one file unless told to split it, and every cold start would then parse
        // code that's only ever imported on demand
        transformServer: (args) => {
          args.nodejs = $resolve([args.nodejs]).apply(([nodejs]) => ({
            ...nodejs,
            splitting: true,
          }));
        },
        // Other stages have no limit, on purpose
        concurrency: webConcurrencyLimits[$app.stage] ?? false,
      },
    });
  },
});
