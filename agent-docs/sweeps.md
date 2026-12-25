# Scheduled sweeps

A **sweep** is work that runs on a timer instead of in answer to a request: it finds whatever has come due (abandoned checkout holds, classified ads past their term, ads about to expire) and acts on it. There are four today, `expire-checkout-holds.ts` (every 5 minutes), `expire-classified-ads.ts` (hourly), `purge-unattached-blobs.ts` and `prune-work-claims.ts` (both daily). Use this for the next one rather than hand-writing a cron.

## Adding a sweep

1. **The handler**, `app/handlers/<name>.ts` (kebab-case, e.g. `purge-unattached-blobs.ts`):

   ```ts
   import { defineSweep } from "./defineSweep";

   export const handler = defineSweep(
     "purge-unattached-blobs",
     async (now) => ({
       purgedCount: await purgeUnattachedBlobs(now),
     }),
   );
   ```

   `defineSweep` (`app/handlers/defineSweep.ts`) gives `run` the time to treat as "now" (so tests pass any), reports a throw to Sentry before the Lambda freezes, and logs the returned summary as one JSON line (`{"sweep":"purge-unattached-blobs","purgedCount":3}`) so CloudWatch shows what each run did. Return a small object of counts.

2. **The schedule**: add one line to `SWEEPS` in `app/handlers/sweeps.ts` (`"purge-unattached-blobs": { every: "1 day" }`, or `{ cron: ... }` for a set time). That is the registry the name above is type-checked against, and which `ballast.config.ts` gives to the `sweeps()` plugin: `sstAppInfra` then creates a `CronV2` and a Lambda per sweep (named e.g. `PurgeUnattachedBlobs`), deployed only after the migrations have run, with the shared runtime, memory, timeout, environment and permissions (`sstAppInfra` applies the shared ones). **You don't edit `sst.config.ts`** (or `ballast.config.ts`), don't write a `CronV2` by hand, and don't give a sweep its own permissions: see `agent-docs/decisions.md`. If the sweep needs a new AWS capability, add it to `permissions` in `sstAppInfra`'s options in `sst.config.ts`, for everyone.

   `sweeps.ts` must import nothing but types: `ballast.config.ts` imports it, and that's loaded at deploy time, with no app environment and no `~` alias, so it can't touch the database, the env or Stripe. That's why the schedule can't live in the handler file itself. `test/handlers/sweeps.test.ts` checks that the registry and the handler files agree (every registered sweep has its file, every `defineSweep` file is registered) and pins the existing Lambdas' names, because renaming a resource replaces its Lambda.

3. **Keep the logic out of the handler file's `handler` export** so it's directly testable: export a plain function (like `expireStaleHolds` or `remindExpiringClassifiedAds`) that takes `now` and whatever it depends on, and call it from the sweep.

## Shape of the logic

A sweep can run twice, overlap itself, die halfway, or be skipped for an hour, and should still end up right: compute from current state, converge, tolerate repeats (see `decisions.md`). That isn't only true of sweeps (a job, or a webhook-driven path, has the same problem), so the machinery isn't sweep-specific either.

**A pure state change** (`expireClassifiedAds`): one guarded `UPDATE ... WHERE <due> RETURNING`. That statement is already atomic, so running it again, or two at once, finds nothing new. Nothing else is needed.

**Anything with a side effect** (an email, a charge, cancelling something at Stripe) follows one lifecycle, `processTracked` in `app/lib/workTracking.server.ts`: **recover** what an earlier run started and never finished, **claim** units of work, **act** on each, **finish** it. Every failure is reported together, after all the units were tried.

What varies is where a unit's progress is recorded, and so how it's claimed and how unfinished work is found again. That is a `WorkTracker`, which you inject:

| Tracker                                                | Progress lives in                                                                                                                                                                       | Unfinished work is found by                     | Exclusive? |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | ---------- |
| `claimsTracker` (`app/lib/workClaims.server.ts`)       | a `work_claims` row per unit, for work whose own row has nowhere to say "started" (a reminder email leaves no trace on the ad)                                                          | a lease running out                             | yes        |
| `waitlistTracker` (`waitlistReconciliation.server.ts`) | the registration's own status (waitlisted, then a hold, then confirmed), so nothing separate to complete or release                                                                     | a hold with no payment row                      | no         |
| `holdExpiryTracker` (`expire-checkout-holds.ts`)       | nothing before the effect: cancelling the PaymentIntent is repeat-safe, and the guarded status change after it is the completion                                                        | the registration still being `awaiting_payment` | no         |
| `announcementTracker` (`eventPublishing.server.ts`)    | the event's own `newEventAnnouncedAt`: the guarded stamp is the claim, it stays on success (it's what the page shows), and a failed enqueue releases it. A request handler, not a sweep | nothing: a failure releases at once             | yes        |

**Choose by the effect.** If it can be made idempotent (a charge with an idempotency key, a guarded cancel), a second attempt is harmless, so progress can live on the row, no lease is needed, and the tracker is not exclusive (an overlapping run may act on the same unit, so `act` must be safe to repeat). If it can't (an email has no key), the unit needs a claim, and the lease decides what a crash costs. `exclusive` is a required field, so every tracker has to say which it is.

**A claims tracker** takes a `scope` (the sweep or job name), a `keyOf` and a `leaseMs`, usually through `processClaimed` (the event announcement fan-out, `app/jobs/announceEvent.ts`, is one: a claim per event and member, so a retry enqueues only the members not yet done). Pass `concurrency` to act on several units at once when each is a slow independent call:

```ts
return processClaimed({
  scope: "expire-classified-ads",
  items: await findClassifiedAdsDueForReminder(now), // whatever is due; no need to filter out what's done
  keyOf: classifiedAdReminderKey, // identifies this unit of work, this time
  act: ({ id }) => enqueue({ adId: id }),
  now,
  leaseMs: 30 * 60 * 1000,
});
```

- **The key** says what "this time" is. Put in it whatever makes a unit new: the reminder is keyed by the ad _and its expiry_, so renewing the ad (a new expiry) starts a new term with its own reminder, and nothing has to clear a stamp.
- **`leaseMs`** says what a crash costs. With a number, a claim whose run died is taken over by a later run once the lease has passed: **at least once**, so a crash between acting and completing repeats the action. With `null`, the claim stays until released: **at most once**, so a crash after claiming loses the unit but repeats nothing. A reminder email prefers the occasional duplicate to a silent loss.
- **`keepWhenDone: false`** makes the claim a lock: finishing (or failing) gives it up and nothing is remembered. Use it when the work's own result says whether it's done and the only problem is two runs overlapping (the `generateBlobVariants` job: two jobs for one image would both make the variants and fail on their unique keys). Choose the lease to sit between the Lambda's timeout and the queue's redelivery time, so a run that's still going keeps its claim and one that died has let go by the time its message comes back.
- `work_claims` has one row per unit of work (one per ad term, one per member per event announcement). The daily `prune-work-claims` sweep deletes completed claims 90 days after they completed (`pruneAndReportWork` from `@ballast-js/jobs/pg/claims`), so **a key must not come due again later than that**: the reminder key names the ad's expiry and the announcement is a one-off, so both are safe. It also reports to Sentry, as one warning, any claim taken 5 or more times without completing: a unit whose runs keep dying. A unit that fails cleanly is released, which forgets its attempts, and is reported when it throws instead.

**Testing a tracker.** `describeWorkTrackerContract` (`@ballast-js/jobs/testing`) is a contract every tracker has to pass (each due unit acted on once and not again, a failing unit doesn't block the rest and is picked up by a later run, and the overlapping-run behavior it declares). A new tracker adds a harness in `test/lib/workTracking.server.test.ts`.

When a sweep hands work to a job (`.perform()`), the job should re-read the row rather than trust its payload, since things change between queueing and running.

## Not for

Anything shorter than a minute, or that must happen at an exact time. EventBridge cron granularity is one minute and a run can be a little late. Something that should happen a few minutes after an event is a delayed job (`delaySeconds`, at most 15 minutes), not a sweep.
