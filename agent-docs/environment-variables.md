# Environment Variables

Every setting is declared once, in the manifest `app/lib/envManifest.ts` (`@ballast-js/config`). `app/lib/env.ts` validates against it, and `sst.config.ts` creates the secrets and environment from it. Read settings through `env`, not `process.env`: a linked secret isn't in the environment.

## Adding one

- **A secret:** add `secret()` to the manifest. `.optional()` means no stage needs it; `.optionalLocally()` means a deploy does but local development doesn't. Then set it for each stage, as below.
- **A value `sst.config.ts` computes** (a bucket name, a queue URL): add `deployed()` and pass it to `sstConfigInfra`.
- **Anything else:** add `variable()`.

## Production (SST Secrets)

`sstAppInfra` (`@ballast-js/app/sst`, called in `sst.config.ts`) gives every `sis-site` Lambda (web server, jobs dispatcher, sweeps and migrator) the same links and environment. Don't give a Lambda a smaller subset; see `agent-docs/decisions.md` for why (the web function and the workers aren't separate security boundaries here, and the same goes for AWS permissions: what the plugins in `ballast.config.ts` add and the `links` option are one shared set). A value that only one function needs and that isn't a secret (like the web function's `AUTH_RP_ID`) goes in that function's own `environment` (the web function's is `web.args.environment`).

To set a secret value before deploying:

```sh
npx sst secret set VAR_NAME <value>
```

**Secrets that `sis-infra` creates** aren't set this way for staging and production. `sis-infra` writes them to SSM (`/sis-site/<stage>/<NAME>`, in its `ssm.tf`), and `sst.config.ts` reads them at deploy time: `DATABASE_URL`, `STRIPE_WEBHOOK_SECRET`, `BETTER_AUTH_SECRET` and `TURNSTILE_SECRET_KEY` (production only). `sst secret set` does nothing for them there. A new value takes effect on the next deploy. Other stages still use `sst secret set`.

`STRIPE_WEBHOOK_SECRET` can hold several secrets separated by commas, and a webhook signed with any of them is accepted. That's for rotating it (`sis-infra`'s `docs/rotating-stripe-webhook-secrets.md`).

`BETTER_AUTH_SECRET` can also be JSON, `{"current": "…", "previous": [{"secret": "…", "expiresAt": "<ISO time>"}]}`, or "current,previous": session cookies signed with a previous secret still work and are re-signed. In the JSON form, a previous secret is no longer accepted once it expires. That's for rotating it (`sis-infra`'s `docs/rotating-the-better-auth-secret.md`).
