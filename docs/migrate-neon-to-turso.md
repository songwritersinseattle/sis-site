# Production Migration Plan: Neon → Turso

## Architecture context

- **App**: AWS Lambda via SST (`sst.aws.React`), DNS on Cloudflare (DNS-only, no proxying)
- **Delivery**: CloudFront → Lambda — Cloudflare only resolves DNS, all traffic hits CloudFront directly
- **Migrations**: Run automatically as a Lambda invocation before each deploy (`drizzle/migrate.ts` → `MigratorFn`)
- **Secrets**: Stored in SST Secrets, injected as environment variables at deploy time
- **Downtime strategy**: AWS WAF rule attached to CloudFront serves a maintenance page during the window

The migration cannot be done live (no logical replication across database engines), so a maintenance window is required. Estimated window: **~15 minutes**.

---

## Phase 0: Prep work (do all of this before the day of migration)

### 0a. Create Turso databases (production and staging)

Use two separate databases in one Turso organization — one per SST stage. Turso's "branching" feature is designed for ephemeral per-PR environments, not permanent staging; separate databases are the right model here.

```sh
# Production
turso db create sis-production --location aws-us-west-2
turso db show sis-production           # note the libsql:// URL
turso db tokens create sis-production

# Staging
turso db create sis-staging --location aws-us-west-2
turso db show sis-staging
turso db tokens create sis-staging
```

### 0b. Update SST secrets

The existing `DATABASE_URL` secret gets replaced with the Turso URL. A new `DATABASE_AUTH_TOKEN` secret is added. Set both for each stage — SST stores secrets per-stage automatically.

```sh
# Production
npx sst secret set DATABASE_URL "libsql://sis-production-xxx.turso.io" --stage production
npx sst secret set DATABASE_AUTH_TOKEN "prod-token" --stage production

# Staging
npx sst secret set DATABASE_URL "libsql://sis-staging-xxx.turso.io" --stage staging
npx sst secret set DATABASE_AUTH_TOKEN "staging-token" --stage staging
```

The staging database starts empty; `MigratorFn` will run Drizzle migrations against it on the first deploy and create the schema from scratch. There's no need to copy production data into staging.

### 0c. Rewrite `drizzle/migrate.ts` for libSQL

The old Postgres version was removed when the schema was converted. Create a new one:

```ts
// drizzle/migrate.ts
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const handler = async () => {
  const client = createClient({
    url: process.env.DATABASE_URL!,
    authToken: process.env.DATABASE_AUTH_TOKEN,
  });
  const db = drizzle(client);
  await migrate(db, { migrationsFolder: path.resolve(__dirname, "drizzle") });
  client.close();
  return { success: true };
};
```

### 0d. Update `sst.config.ts` to add `DATABASE_AUTH_TOKEN`

Add a new secret and pass it everywhere `DATABASE_URL` is already passed:

```ts
const databaseAuthToken = new sst.Secret("DATABASE_AUTH_TOKEN");

// In buildAndRunMigrator — add to environment:
DATABASE_AUTH_TOKEN: databaseAuthToken.value,

// In the sst.aws.React environment block — add:
DATABASE_AUTH_TOKEN: databaseAuthToken.value,
```

### 0e. Set up the AWS WAF maintenance rule (do this in advance, leave it inactive)

**Already done.** The Web ACL `sis-maintenance` has been created and attached to the production CloudFront distribution (`E22DASUMH7VHZ`). Its default action is **Allow** — traffic is unaffected until you flip it.

**To enable maintenance mode** (run at the start of the window):

```sh
# Fetch the current lock token (required by WAF on every update)
LOCK=$(aws wafv2 get-web-acl --profile sis --region us-east-1 --scope CLOUDFRONT \
  --name sis-maintenance --id aeae1182-7b46-4597-9dac-6fa9c48891c9 \
  --query LockToken --output text)

aws wafv2 update-web-acl --profile sis --region us-east-1 --scope CLOUDFRONT \
  --name sis-maintenance --id aeae1182-7b46-4597-9dac-6fa9c48891c9 \
  --lock-token "$LOCK" \
  --default-action '{"Block":{"CustomResponse":{"ResponseCode":503,"CustomResponseBodyKey":"maintenance"}}}' \
  --custom-response-bodies '{"maintenance":{"ContentType":"TEXT_HTML","Content":"<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"UTF-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Scheduled Maintenance – Songwriters in Seattle</title><style>body{font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#f9f5f0}div{text-align:center;max-width:480px;padding:2rem}h1{font-size:1.75rem;margin-bottom:1rem}p{color:#555;line-height:1.6}</style></head><body><div><h1>Scheduled Maintenance</h1><p>Songwriters in Seattle is undergoing brief scheduled maintenance and will be back shortly. Thank you for your patience!</p></div></body></html>"}}' \
  --rules '[]' \
  --visibility-config 'SampledRequestsEnabled=true,CloudWatchMetricsEnabled=true,MetricName=sis-maintenance'
```

Changes propagate globally to CloudFront in under a minute.

**To disable maintenance mode** (run after smoke test passes):

```sh
LOCK=$(aws wafv2 get-web-acl --profile sis --region us-east-1 --scope CLOUDFRONT \
  --name sis-maintenance --id aeae1182-7b46-4597-9dac-6fa9c48891c9 \
  --query LockToken --output text)

aws wafv2 update-web-acl --profile sis --region us-east-1 --scope CLOUDFRONT \
  --name sis-maintenance --id aeae1182-7b46-4597-9dac-6fa9c48891c9 \
  --lock-token "$LOCK" \
  --default-action '{"Allow":{}}' \
  --custom-response-bodies '{"maintenance":{"ContentType":"TEXT_HTML","Content":"<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"UTF-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Scheduled Maintenance – Songwriters in Seattle</title><style>body{font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#f9f5f0}div{text-align:center;max-width:480px;padding:2rem}h1{font-size:1.75rem;margin-bottom:1rem}p{color:#555;line-height:1.6}</style></head><body><div><h1>Scheduled Maintenance</h1><p>Songwriters in Seattle is undergoing brief scheduled maintenance and will be back shortly. Thank you for your patience!</p></div></body></html>"}}' \
  --rules '[]' \
  --visibility-config 'SampledRequestsEnabled=true,CloudWatchMetricsEnabled=true,MetricName=sis-maintenance'
```

### 0f. Write the data migration script

Create `scripts/migrate-neon-to-turso.ts`. The script:

1. Reads all rows from Neon via the `pg` driver
2. Inserts them into Turso via `@libsql/client` in foreign-key dependency order
3. Splits the `user.roles` Postgres array into individual `user_roles` junction rows

Tables are inserted in this order to satisfy foreign keys:

```
user
session, account, verification       (→ user)
event_categories
category_fields, registration_tiers  (→ event_categories)
event_series                         (→ event_categories)
series_schedule_history              (→ event_series)
events                               (→ event_series)
series_tier_defaults                 (→ event_series, registration_tiers)
event_tier_settings                  (→ events, registration_tiers)
registration_requests                (→ events, registration_tiers, user)
registrations                        (→ events, registration_tiers, user, registration_requests)
user_roles                           (→ user, from user.roles array)
```

Type conversion notes — most are handled automatically by Drizzle on insert:

- **Timestamps**: Postgres `Date` objects → Drizzle converts to epoch-ms integers for SQLite
- **Booleans**: Postgres `true`/`false` → Drizzle converts to `0`/`1`
- **JSONB**: Postgres returns parsed objects → Drizzle re-serializes as JSON strings
- **Enums**: Already stored as strings in Postgres, pass through unchanged
- **`user.roles` array**: Must be stripped from the user row and expanded into `user_roles` rows manually

Script sketch:

```ts
// scripts/migrate-neon-to-turso.ts
import pg from "pg";
import { createClient } from "@libsql/client";
import { drizzle as pgDrizzle } from "drizzle-orm/node-postgres";
import { drizzle as libsqlDrizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import * as Schema from "../app/lib/db/schema";

const pgPool = new pg.Pool({ connectionString: process.env.NEON_URL });
const libsql = createClient({
  url: process.env.TURSO_URL!,
  authToken: process.env.TURSO_TOKEN,
});
const dest = libsqlDrizzle({
  client: libsql,
  schema: Schema,
  casing: "snake_case",
});

// Create schema in Turso first (idempotent)
await migrate(dest, { migrationsFolder: "./drizzle" });

const tables = [
  { pgName: "user", dest: Schema.user },
  { pgName: "session", dest: Schema.session },
  { pgName: "account", dest: Schema.account },
  { pgName: "verification", dest: Schema.verification },
  { pgName: "event_categories", dest: Schema.eventCategories },
  { pgName: "category_fields", dest: Schema.categoryFields },
  { pgName: "registration_tiers", dest: Schema.registrationTiers },
  { pgName: "event_series", dest: Schema.eventSeries },
  { pgName: "series_schedule_history", dest: Schema.seriesScheduleHistory },
  { pgName: "events", dest: Schema.events },
  { pgName: "series_tier_defaults", dest: Schema.seriesTierDefaults },
  { pgName: "event_tier_settings", dest: Schema.eventTierSettings },
  { pgName: "registration_requests", dest: Schema.registrationRequests },
  { pgName: "registrations", dest: Schema.registrations },
];

for (const { pgName, dest: table } of tables) {
  const { rows } = await pgPool.query(`SELECT * FROM "${pgName}"`);
  // Strip roles array from user rows — handled separately below
  const filtered =
    pgName === "user" ? rows.map(({ roles: _, ...rest }) => rest) : rows;
  // Insert in chunks of 500 to stay within libsql request size limits
  for (let i = 0; i < filtered.length; i += 500) {
    await dest.insert(table).values(filtered.slice(i, i + 500));
  }
  console.log(`${pgName}: ${rows.length} rows`);
}

// Expand user.roles Postgres array → user_roles junction rows
const { rows: users } = await pgPool.query(`SELECT id, roles FROM "user"`);
const roleRows = users.flatMap((u) =>
  (u.roles as string[]).map((role) => ({ userId: u.id, role })),
);
if (roleRows.length > 0) {
  await dest.insert(Schema.userRoles).values(roleRows);
}
console.log(`user_roles: ${roleRows.length} rows`);

await pgPool.end();
libsql.close();
console.log("Migration complete.");
```

> **Note**: `pg` must be temporarily added back as a dev dependency for this script. Remove it after the migration is done.

### 0g. Test the migration against production data before the window

```sh
NEON_URL="$PROD_DATABASE_URL" \
TURSO_URL="libsql://sis-staging-xxx.turso.io" \
TURSO_TOKEN="..." \
yarn tsx scripts/migrate-neon-to-turso.ts
```

Run this at least once before migration day and verify row counts match between Neon and Turso.

---

## Phase 1: Maintenance window (day of migration)

### Step 1 — Enable maintenance mode

Run the **enable maintenance mode** command from section 0e above. CloudFront picks up the change in under a minute globally.

### Step 2 — Wait for in-flight requests to drain

Wait ~30 seconds for any requests already being processed by Lambda to finish.

### Step 3 — Run the migration script

```sh
NEON_URL="$PROD_DATABASE_URL" \
TURSO_URL="libsql://sis-production-xxx.turso.io" \
TURSO_TOKEN="your-token" \
yarn tsx scripts/migrate-neon-to-turso.ts
```

### Step 4 — Verify row counts

```sh
turso db shell sis-production \
  "SELECT 'user' as t, COUNT(*) FROM user
   UNION ALL SELECT 'events', COUNT(*) FROM events
   UNION ALL SELECT 'registrations', COUNT(*) FROM registrations
   UNION ALL SELECT 'registration_requests', COUNT(*) FROM registration_requests;"
```

Compare against counts from Neon before you started.

### Step 5 — Deploy the new code

```sh
npx sst deploy --stage production
```

SST will invoke the `MigratorFn` Lambda (which runs Drizzle migrations against Turso — safe to re-run, it's idempotent) and then deploy the updated app.

### Step 6 — Smoke test

Hit a few key pages and verify they load correctly with real data before re-enabling traffic.

### Step 7 — Disable maintenance mode

Run the **disable maintenance mode** command from section 0e above. Traffic resumes immediately.

**Total expected downtime: ~12 minutes** (30s drain + <1 min migration + ~10 min SST deploy)

---

## Rollback plan

At any point before step 7, rolling back is instant:

1. Switch the WAF rule back to COUNT → traffic resumes hitting the existing Lambda (which still points to Neon until the deploy completes)
2. If the deploy has already finished and the new code is broken: set the `DATABASE_URL` SST secret back to the Neon URL and redeploy from the previous commit

Neon data is untouched throughout the entire process — nothing is deleted or modified on the Neon side.

---

## Phase 2: Cleanup (one week after migration, once stable)

1. Delete the WAF Web ACL (saves ~$5/month)
2. Remove `PROD_DATABASE_URL` from `.env`
3. Delete `scripts/migrate-neon-to-turso.ts`
4. Remove the temporarily re-added `pg` dev dependency
5. Replace `pull_production_db.ts` with a Turso equivalent using the Turso CLI:
   ```sh
   turso db shell songwritersinseattle --output json > local_backup.json
   ```
   (Or use `turso db dump` once that feature is stable)
6. Decommission the Neon database
