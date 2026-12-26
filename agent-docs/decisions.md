# Settled decisions

A short log of things that were actually decided — weighed, discussed, and
chosen over a real alternative — as opposed to patterns that just happen to
repeat in the code. If you're about to "fix" or "simplify" something listed
here, that's a signal to raise it again explicitly rather than change it
quietly: the surprising choice was made on purpose.

This is not a changelog and not meant to be exhaustive. Add an entry when a
decision has (a) a real rejected alternative and (b) a decent chance someone
looks at the resulting code later and assumes it's a mistake or leftover
precedent. Cite the issue/PR where the discussion actually happened.

## Background jobs (#343)

**`JOB_ADAPTER` is an explicit, required, per-environment setting —
never inferred.** `.perform()`'s behavior (from the queue in `app/jobs/defineJob.ts`: run
inline / no-op / enqueue to SQS) is selected by one required env var,
`JOB_ADAPTER: "async" | "test" | "sqs"`, set once per environment (`.env`,
`app/test/env.ts`, `sst.config.ts`). Earlier drafts tried inferring the mode
from `NODE_ENV`/`AWS_LAMBDA_FUNCTION_NAME` instead; rejected because
piecing together the right mode from ambient signals is harder to reason
about than a first-class setting — this mirrors Rails'
`config.active_job.queue_adapter`, which is likewise explicit per
environment rather than inferred. It's `.optional()`-free in
`app/lib/env.ts` on purpose: an unset adapter should fail loud, not
silently default to something (see the "fail loud on conflicts"
convention).

The adapters themselves are Ballast's. `defineJob.ts` only picks one:
`"async"` gives the queue Ballast's in-process producer, and `"test"` and
`"sqs"` leave it to Ballast's default, which is nothing under `NODE_ENV=test`
and, deployed, the queue that the `sqsJobs()` plugin provides.

**`.perform()` never blocks the caller, in any adapter, including
`"async"`.** The inline/dev adapter runs the handler fire-and-forget
(`void handler(...).catch(...)`), not awaited. This was checked
deliberately: awaiting it directly would reintroduce exactly the
request-blocking problem that moved event-announcement fan-out onto a
queue in the first place (#66). If `"async"` mode looks slow or you're
tempted to `await` it for "correctness," don't — that's the point being
protected.

**The web function and the workers are not separate security boundaries, so
every `sis-site` Lambda gets the same environment and the same AWS
permissions.** Giving the web function and the background workers (the job
dispatcher and the scheduled sweeps) different trust levels was considered and
judged not worth it. This is one codebase and one trust level, the same way a
Rails app's job worker boots with the whole app's config, since the app boots
in-process either way. It applies to both halves of a Lambda's access:

- **Environment.** The job dispatcher, the scheduled sweeps
  (`app/handlers/expire-*.ts`), the migrator and the web function all boot with
  the same environment, which `sstAppInfra` (`@ballast-js/app/sst`) builds in
  `sst.config.ts` (the queue URL, job adapter and other plain settings) and the same linked secrets (every `sst.Secret` in the
  settings manifest), and handler code imports `~/lib/env`, `~/lib/db`,
  `~/lib/mail.server` and `~/lib/stripe.server` directly, the same way ordinary
  app code does.
- **IAM.** `sstAppInfra`'s `mail`, `jobs` and `links` options in `sst.config.ts` are
  one shared set (SES send, `sqs:SendMessage` on the jobs queue, and the uploads
  bucket) applied to the web function, the jobs dispatcher, every sweep and the
  migrator. A new capability is added there once, for all of them.

IAM was the last piece to follow. For a while each Lambda had its own permission
block "scoped to what its code calls" (and an earlier version of this note said
IAM was meant to stay that way), which was inconsistent with the decision
above, since there was never a separate security boundary for it to protect.
Unified in #500. The migrator was left out at first (it only ran SQL, so it called no AWS API), but it already had every secret, so that bought nothing, and it now runs data backfills that read the uploads bucket (#497); it gets the same set.

The narrow pattern also had real costs, which is why this wasn't a close call.
For the environment it was duplicated logic the narrow Lambdas couldn't import
(a copy of the price-lookup rule, a second DB client factory, a second mail
transport factory), and a failure mode that only appeared in a deployed Lambda:
a handler reaching a module that wanted a secret it didn't have, which local
`.env` files and mocked tests never caught. Permissions have the same failure
mode: code reachable from one function (a job's `.perform()`, mail, storage) is
reachable from the others, so a per-function subset breaks the day a code path
reaches a permission that function lacks. The cost, accepted: a worker holds
permissions its current code doesn't use (a sweep can send email), and a
compromise of any one of these functions has what all of them have.

This is a deliberate reversal of an earlier, _unconsulted_ pattern (per-handler
`process.env` reads, a separate `createDb`/mail transport, and library modules
written to avoid `~/lib/db` and `~/lib/env`). It was first reversed for the job
dispatcher, which the user chose to widen, and then everywhere else it had been
applied. Don't "fix" any of this back to a narrowly-scoped pattern, or
reintroduce a per-Lambda environment or permissions block, without raising it
again.

**Waitlist promotion is a reconciliation, not an event handler.**
`reconcileWaitlist(eventId, tierId)` (`app/lib/events/waitlistReconciliation.server.ts`)
works out from the database how much room a tier has (capacity minus
confirmed registrations and live holds) and fills it from the front of the
waitlist, so running it twice, or from several places, is a no-op the second
time. The earlier `promoteNextWaitlisted` only worked if it ran exactly once
per freed spot — it picked the person at run time and never checked for room —
which at-least-once delivery (a retried job, a webhook redelivery) breaks in
both directions: a duplicate over-promotes, a lost trigger strands the spot.
Everything that might have opened room calls the reconcile (a cancellation, a
failed payment, an admin changing an event's capacity), and the expiry cron
reconciles every upcoming tier with a waitlist on each run, which also heals
any trigger that was lost. A promotion claims a spot in a short transaction
under a per-(event, tier) advisory lock (`lockTierCapacity`, which
`createAttendeeRsvp` takes too), and only then makes the Stripe charge, keyed
by registration so a repeat is a replay and never a second charge. Prefer this
shape — compute from current state, converge, tolerate repeats — over
"deliver this message exactly once" for any new side effect that has to
happen at least once; see the `#372` discussion.

**One shared SQS queue, not one per job.** Consolidated 4 queues/DLQs/
Lambdas into one (`Jobs`/`JobsDLQ` in `sst.config.ts`). Accepted tradeoff:
`visibilityTimeout` is now 6 minutes and the Lambda timeout 1 minute,
uniformly — a real increase over 2 of the 4 original per-job settings
(previously 1 min / 30s for the two faster jobs). Chosen for one queue's
worth of settings to reason about over per-job tuning; not an oversight.
The old queue-level 5-minute delay for message notifications moved to a
per-message `DelaySeconds` (`sendNewMessageNotificationJob`'s
`delaySeconds: 300`) — it only applies under the `"sqs"` adapter; the
`"async"` adapter deliberately ignores it (see `defineJob.ts`'s comment).

**`announceEvent`'s fan-out dropped its manual `SendMessageBatchCommand`
chunking-by-10 in favor of `Promise.all` over individual `.perform()`
calls.** Confirmed by reading the code before removing it: the chunking
existed only because of `SendMessageBatchCommand`'s 10-entries-per-call API
ceiling, not a deliberate throttle. No code needs `sqs:SendMessageBatch`
permission anymore.

## Drizzle relations (#348)

**Relations are defined with the 0.x `relations()` API in
`app/lib/db/schema.ts`, even though Drizzle 1.0 removes it.** Adopted
incrementally, starting with the comments code, because the call-site
savings (no hand-written `select` + `innerJoin` + row-shape mapping, and
no separate `inArray` "fetch the children" queries) were worth it without
waiting for 1.0, which has no firm date. The accepted cost: all of it —
relation definitions and every `where`/`orderBy` — gets rewritten with
`defineRelations` and the object-style query syntax at the v1 upgrade,
which has to rewrite every existing `db.query.*` call regardless. Don't
revert these to joins on the grounds that they'll be redone; do expect
that rewrite when upgrading. Note this was _not_ a line-count win on its
own: call sites shrank ~100 lines but the definitions cost ~120 (net +20
production lines), so don't justify further conversions by LOC alone.

**Some joins were deliberately left as query-builder joins.** Not
unmigrated leftovers:

- The `coalesce(events.categoryId, eventSeries.categoryId)` category joins
  (`rsvp.server.ts`, `routes/events/index.tsx`): not a plain foreign key.
- `applicantHistory.server.ts`: filters and orders on joined columns,
  which relational queries can't do without `exists()` subqueries and a
  raw `orderBy`.
- Queries that order by a joined table's column: relational queries only
  order by the queried table's own columns, so e.g. `getReportedComments`
  queries comments filtered by `exists(...)` on unresolved reports instead
  of querying reports and sorting in memory.
- The `inArray` filters over a composite key (eventIds × tierIds,
  seriesIds × dates): there's no parent row to hang a relation on.

(The `registrations` → `user` joins that were originally left alone here —
`registrations.userId` was nullable — were converted in #357 once #349 made
the column `NOT NULL`. `getAllConfirmedAttendees` dedupes by user in code,
since relational queries have no `selectDistinct`.)

**Selections on `user` rows keep an explicit `columns` list; don't
"simplify" them to `with: { user: true }`.** The list is the privacy
boundary keeping `email`, `banned`, `bio` and the rest of the Better Auth
user row out of loader output. Base-table `columns` lists were dropped
where the result is consumed field by field, but are kept wherever rows
are spread into client-bound data (`getEventComments`,
`getUserPaymentsWithEvents`, which would otherwise expose Stripe IDs).

**A series' schedule is structured columns, not an RRULE string (#415).**
`event_series` stores the recurrence as `recurrence_*` columns, the time of
day as `start_time`/`end_time` (`time`, null = no schedule yet) and the zone
as `time_zone`. The schedule form only ever builds weekly or
nth-weekday-of-the-month rules, so a stored RRULE was a lossy encoding of a
small record that also couldn't carry the time of day or zone. `seriesRRule`
builds an RRULE on demand for `rrule-temporal` to evaluate; it is never
stored. Recurrence stays a date pattern evaluated on bare dates, with the
wall-clock time applied separately in the series zone (so `UNTIL` stays an
inclusive date). **Don't reintroduce a stored RRULE or `DTSTART;TZID`**, and
if a new pattern is needed, add a column rather than a free-form string.

**An event's time is two instants plus a zone, nothing else (#389, #406).**
`events.starts_at`/`ends_at` (`timestamptz`, NOT NULL) are the only stored
time; `time_zone` is the zone to read them in. The local date and wall-clock
times are always derived (`eventLocalSchedule`, `eventLocalDateSql`), and
writers that take a wall-clock date/time convert once on the way in
(`eventInstantColumns`; `changedSchedule` in `eventLifecycle.server.ts` for
edits). **Don't add a date or time-of-day column back to `events`** — the
"which of the two is right" problem is what the rollout removed. Ambiguous
local times follow Postgres `AT TIME ZONE`: a time in the skipped spring hour
moves forward, one in the repeated autumn hour is standard time. Test
fixtures build the instants with `eventTimes` from `~/test/events`.

## Ownership checks (#615)

**Ownership is an ability rule, and lib functions take the ability, not a `userId`.** `reg.userId !== userId` inside a function becomes `ability.canOne("delete", "Registration", reg)`, with the owner's rules defined once in `defineAbilitiesFor`. Rejected: checking at the route and leaving the lib functions unguarded (any future caller has to remember to check), and keeping `userId` and rebuilding an ability inside each call (an ability per call, and the same shape as before). This also removed a hack: an organizer cancelling a member's registration used to call `cancelRsvp(registrationId, registration.userId)`, posing as the owner to pass the check. They now pass their own event ability, which lets them cancel that event's registrations. The one behavior change is that site admins (and site-wide `manage_events` holders) can cancel any registration through the same function. #616–#618 follow this pattern. Where the function also needs the acting user's id as data (a message's sender, the viewer's participant row), it takes both the id and the ability; the ability decides, the id is just who is acting.

## Database access (#645)

**Queries and writes live in repositories, one file per table; nothing else touches the database.** A repository takes `dbOrTx` as an argument, runs the queries and writes for its table, and returns rows. It knows nothing about who is asking or what a page needs. The code above it (`app/lib` modules, loaders, actions) checks authorization and input, calls repositories, sends email, and shapes the result. This is the pattern Larp Library already uses (`app/.server/repositories/`, one file per table, with its own tests against the test database).

Why: it keeps the policy (who may do what) readable apart from the SQL, gives each table's queries one home so they aren't copied between modules, and makes the code above it testable with stand-ins.

The layout is `app/lib/repositories/<table>.server.ts`; its rules are in `agent-docs/drizzle.md` ("Repositories").

The migration is table by table (#645), so most tables don't have a repository yet. That isn't a mistake to fix piecemeal: until a table's repository exists, code that needs it keeps querying where the neighbouring code does. Don't invent a one-off repository for a single module. Whether a lint rule enforces the boundary is decided at the end (#692).

New code that touches a table that already has a repository uses it rather than querying beside it.

## Markdown renderers (#621)

**Two renderers, and which one you use depends on who wrote the content.** `renderMarkdown` (`app/lib/markdown.ts`) is for content any member can submit (bios, comments, event descriptions, messages): it allows no images, iframes or inline styles. `renderTrustedMarkdown` (`app/lib/trustedMarkdown.ts`) is for pages and posts, which editors write: raw HTML is allowed through, but only the sanitizer's allowlist survives. Rejected: one renderer with a flag, because a flag on the wrong call turns member input into editor input, which is the mistake that matters.

What the trusted renderer keeps: images, figures, tables; `<iframe>` only for the hosts in `IFRAME_HOSTNAMES` (always rewritten to https, and removed outright rather than left empty when the host isn't listed); inline `style` on iframes only, and only width/height. What it never keeps: script, style, forms, `object`/`embed`, event handlers, `javascript:` and `data:` URLs, and author-chosen `id`s (headings get theirs from us, so a page can't shadow a global). Add an embed host when a page needs one; the tests pin each of these.

It also returns the headings (h2–h6, with the ids it wrote), resolves relative image paths against `imageBaseUrl`, and `createTrustedExcerpt` makes the plain-text description, replacing slicing the raw body. Legacy MDX pages write iframes in JSX form (`frameBorder`, `style={{…}}`); the migration into the database (#620) has to emit the HTML form (`frameborder`, a style string), which is what the fixture in `test/fixtures/legacy-content.md` uses.

## Viewing as a member (#654)

**Our own start endpoint, not better-auth's.** The admin plugin's `impersonateUser` decides with its own `hasPermission` on `session.user.role`, which our superadmins don't have (roles live in `user_roles`, and the abilities are the one source of truth). `POST /api/auth/impersonation/start` (`impersonation()` in `impersonation.server.ts`) asks the ability instead, then creates the session and swaps the cookies the way the plugin does, so the plugin's `stop-impersonating` endpoint still works unchanged. The admin plugin's own `impersonate-user` endpoint is left in place but unusable by anyone, since nobody has its role.

**A subject of its own.** `create` `Impersonation`, conditioned on `{ targetUserId, targetRoles }`, rather than `impersonate` on `User`: `manage User` would otherwise include it for any role later given user administration. This differs from the wording of the issue.

**Read-only is a superset of the issue's guard list.** The issue named the risky actions to refuse (password, email, deletion, payment, sending messages). Listing them would miss the next one added, so every non-GET request is refused while impersonating, except stopping and signing out. Loaders that write on GET must skip the write (done for marking a conversation read). The cost is that an admin can't reproduce a bug that needs a submit; they can watch, not act.

**Audit.** One `impersonations` row per start, with no foreign keys so it outlives the accounts. `endedAt` is set when the admin stops or signs out; an open row whose `expiresAt` has passed ended then (the session cannot outlive it), and nothing sweeps it.

## Content tables (#620)

`pages`, `posts`, `terms`, `taggings`, `content_revisions` and `navigation_items` (schema.ts, migration `0038`) hold what is in `content/` and `app/navigation.json` today. Nothing reads them yet.

- **Polymorphic by type name, with a CHECK on it.** `taggings` and `content_revisions` point at a record by `recordType` and `recordId` with no foreign key, so pages can be tagged later without a new table. The cost is that deleting a post must delete its taggings in the same transaction (revisions are kept on purpose). The CHECK lists the allowed types, so a typo fails at the database; adding a type means a migration.
- **Navigation links to a page by id, `restrict` on delete.** Renaming a slug doesn't break the menu, and deleting a page the menu uses is refused rather than silently dropping or blanking the entry. A CHECK (`navigation_items_shape`) enforces which columns each kind may have: a link has exactly one of page or path, a divider has neither a label nor a link.
- **Icons stay a code list.** `icon` is text; the names are the ones `NavigationBar` knows, validated in the app (a new icon is a line of code, as now), not a table.
- **Authors:** `authorUserId` is set null when the member goes. A post is credited by `authorName` (a byline) whenever it has no linked member, so an author with no account keeps their credit; `legacyAuthorLogin` is the WordPress login, an identifier for linking later, not something to print. **Rejected:** an `authors` table (more machinery than a handful of bylines need; revisit if bylines get bios or pages) and placeholder `user` rows (`user.email` is required and unique, and we have no addresses for these people).
- **No drizzle-zod schemas yet.** They arrive with the admin forms (CMS 3), which are what need them.

## Importing the content (#622)

**Removed in #631:** the importer, its backfill, `contentAuthors.json`, `wordpress-authors.ts` and `scripts/diff-content.ts` are gone, with `content/`. What follows is the record of what the import did.

`importContent` (`app/lib/contentImport.server.ts`) fills the content tables from `content/` and `app/navigation.json`, in one transaction, **only when pages, posts, terms and navigation items are all empty**. It runs as the `import-content` backfill on every deploy, so a second run, or a site that has started editing in the admin, is untouched. Delete the backfill and `contentAuthors.json` once every environment has been through it.

- **MDX becomes markdown at import.** A JSX `<iframe>` becomes an HTML one (`frameBorder` to `frameborder`, a style object to a style string) and `{/* */}` becomes an HTML comment, so a stored body is plain markdown for `renderTrustedMarkdown`. Any other JSX expression makes the import throw rather than store something half-converted.
- **Authors.** Every post gets `authorName` from the WordPress display name (`wordpress-authors.ts`) and keeps `legacyAuthorLogin`. `app/lib/backfills/contentAuthors.json` maps a login to a user id; one that isn't a user in that database is reported and left unlinked. Linking later is one `update posts set author_user_id = ... where legacy_author_login = ...`.
- **Drafts.** `_drafts/*.md` and the four `.mdx` posts with no `date` (`id-690`, `id-725`, `id-1749`, `id-1753`) import unpublished, because `publishedAt` null is a draft. The four were in WordPress's Pending Review and never published (status `pending`, no slug, no GMT date, per the 2024 export); the old MDX conversion made them public by accident. Their frontmatter now names their authors, from the export, and a comment says when each was submitted.
- **Terms** take their slug as their name, as the tag pages show it now.
- **`scripts/diff-content.ts`** renders every page and post from the files and from the database and compares the normalised HTML. What it accepts, and why, is in `KNOWN_DIFFERENCES` and `normalizeHtml`: pipe tables now render, bare addresses are linked, `http` embeds are upgraded to `https`, and three bodies with a backslash-escaped bare URL (inside a dead `[audio:]` shortcode) carry the backslash into the link.

## Serving pages from the database (#623)

`/:id` (`routes/page.tsx`) and the home route's `index` page read the `pages` table through `getPublishedPage` (`app/lib/pages.server.ts`), which renders the markdown with `renderTrustedMarkdown`.

- **Pages aren't prerendered.** A prerendered file is as old as the last build and would shadow the row, so `react-router.config.ts` no longer lists them; an edit shows at once. `assets: { purge: true }` in `sst.config.ts` removes the old `about/`, `faq/` and `.data` files from the bucket on the first deploy, and CloudFront's routing only sends a top-level path to S3 when the build has a file or folder of that name, so every page path now reaches the server. Posts and the archives followed in #624, so nothing is prerendered.
- **No CDN cache for now.** A short `s-maxage` was built and checked (CloudFront's cache key ignores cookies, so it is safe only while a page's response is the same for everyone) and then dropped as not worth it. If it comes back: put `Cache-Control` on the loader and a `headers` export that passes it on, which covers the document and the `.data` request, and keep `userContext` out of this loader.
- **A draft is a 404 here.** The public route doesn't vary by viewer, so it can't show an editor what it hides from everyone else. The admin screens preview drafts.
- **The FAQ's contents list is a setting.** `faq.tsx` existed only to list the page's headings above it; that is now `pages.showTableOfContents`, which the import turns on for `faq`, and `/faq` is an ordinary page. The list's heading is the page's title, so it reads "FAQ" where it used to read "Frequently Asked Questions"; retitle the page in the CMS if that matters.
- **Reserved slugs.** `isReservedSlug` (`app/lib/reservedSlugs.ts`) says whether a slug is taken by a route or a static file: the first segment of every static path in `routes.ts` (imported, so a new route reserves its name by existing), plus `STATIC_TOP_LEVEL_NAMES`, which a test checks against `public/`. The page admin form (#626) calls it before saving. The imported `events` page is one such slug: `/events` has always been the calendar, and that page is unreachable.

## Serving posts from the database (#624)

The post list, a post, the tag, category and author archives and the old WordPress redirects read `posts`, `terms` and `taggings` through `app/lib/posts.server.ts`. A post with no `publishedAt` is a draft and a 404.

- **Nothing is prerendered.** `prerender()` is gone from `react-router.config.ts`, so the static build holds only `public/` and `assets/`. That matters beyond tidiness: SST sends a path to the bucket whenever the build has a top-level file or folder of that name, so a folder called `posts/` (or `tag/`, `events/`) in the build makes every `/posts/:slug` a bucket lookup that fails. The old prerender list and its comments about `/posts` and `/events` were workarounds for exactly that.
- **Post images moved to `/post-content/images/`.** `public/posts/images` was a link to `content/posts/images`, which made `posts/` a top-level folder in the build. The link is now `public/post-content/images`, and posts render relative `images/a.jpg` against `POST_IMAGE_BASE_URL` (`/post-content/`), so no stored body changed. `/posts/images/*` redirects (301) to the new address for links from outside. Don't put a folder named like a route in `public/`: `STATIC_TOP_LEVEL_NAMES` lists what's there and a test keeps it honest.
- **The author archive is keyed by the WordPress login** (`/author/charseawell`), which every imported post keeps in `legacyAuthorLogin`. The byline is `authorName`. Linking a post to an account (`authorUserId`) doesn't change what the public sees; nothing public reads the member's own name or profile. A post with a byline but no login has no archive to link to.
- **Tags and categories show the term's `name`.** Imported terms have their slug as their name, so the pages read as before.
- **Dates are written in UTC.** A post's date is a day stored as midnight UTC. The old pages formatted it in the viewer's zone, which showed the evening before in Seattle once the browser took over from the server's render.
- **An archive shows all its posts on one page**, as it did. The author archive for the site account has 59.
- **What's left of the MDX loader** (`content-loader.server.ts`) is only what `scripts/diff-content.ts` calls. Both go with the rest of the file-based content (#631).

## Serving navigation from the database (#625)

The root loader returns the menu (`getNavigation`, `app/lib/navigation.server.ts`), and `NavigationBar` takes it as its `navigation` prop. It no longer imports `navigation.json` or reads any page: a link to a page carries the page's slug and title, joined in the same query, so a renamed page or slug shows in the menu at once.

- **The menu is the same for everyone.** Entries only members see are sent with `audience: "members"` and hidden by the bar for a visitor who isn't signed in, as before; the server doesn't filter them. They were always visible in the page source (the JSON was in the client bundle), and keeping the response the same for every visitor is what would let it be cached.
- **A link to an unpublished page is left out**, as a link to a missing page always was. The database refuses to delete a page the menu links to, so a link never points at nothing.
- **Icon names are checked when the menu is read**, not when it is parsed from JSON: an unknown name in the table is ignored (no icon) rather than failing every page. `NAVIGATION_ICON_NAMES` (`app/lib/navigation.ts`) is the list, and the bar's icon map must cover it (a type error otherwise).
- **Depth.** The bar draws submenus holding links, dividers and headings, so that's all `getNavigation` returns; a deeper tree in the table isn't shown.
- **Not done here:** `app/navigation.json` and `.pages.yml` (Pages CMS's config, which pointed at it and at `content/`) were left for later. `navigation.json` went with #631 and `.pages.yml` with #670; Pages CMS itself no longer edits anything the site reads.

## Page admin (#626)

`/admin/cms/pages` lists, creates, edits, previews and deletes pages (`app/routes/admin/pages/`, `app/lib/pageAdmin.server.ts`). The layout is gated by `manage` `Page`, and each action checks its own: `create` on `new`, `update` and `delete` on the record.

- **The body opens in rich text only when rich text can write it back unchanged.** What the rich-text mode holds is in `markdownEditorSchema.ts` (see "Rich-text editor: tables and raw HTML (#677)"); anything else it rewrites or drops. `markdownEditorMode` (`app/lib/markdownEditorMode.server.ts`) runs the editor's own parser and serializer over the body in the loader and compares the rendered HTML; a difference opens it in source. Changes that don't alter what a visitor sees (`_x_` written back as `*x*`, bold and italic nested the other way, a link split around a bold word) don't count, but they do change the markdown text, so a first save in rich text can show as a larger diff in the history than the edit was. `MarkdownEditorField` takes a `defaultMode` for this, and the toggle still switches either way. The source editor wraps lines, because a markdown paragraph is one long line.
- **Every save that changes the title or body adds a `content_revisions` row**, signed by the editor, in the same transaction. A save that only changes the slug or a setting adds none, so the history is real edits. The import wrote each page's first revision; nothing else wrote revisions until now, which is why the history UI (#630) depends on this. Deleting a page keeps its revisions.
- **A slug that changes warns, and lists what links to the old address.** `findLinksToSlug` looks in other pages' and posts' bodies for `](/slug)` and `href="/slug"` (with a fragment, query, title or this site's domain). The warning also names what it can't see: bookmarks, other sites and search results. Menu entries link by page id, so they follow a rename and are not in the list. It warns but doesn't block, and doesn't leave a redirect: that is a decision for later, if broken links turn out to matter.
- **Slug rules** are `^[a-z0-9]+([-_][a-z0-9]+)*$` (`app/lib/pageSlug.ts`), which every imported slug passes, and what lets the slug go into a regular expression unescaped. A blank slug on a new page is made from the title; on an edit it is an error, since guessing would silently move the page.
- **A reserved slug is refused only when it is being chosen.** The imported `events` page sits on an address the site serves, so it can never be reached; if the check ran on every save it could never be edited, even to fix that. The edit screen says so instead.
- **Duplicates are caught by the unique constraint**, not by looking first: `isSlugTakenError` reads the SQLSTATE and constraint name off the error's `cause`, and the action turns it into a form error.
- **A page the menu links to can't be deleted.** The foreign key is `restrict`, so the delete would fail anyway; the action asks first and says how many menu entries are in the way.
- **A new page starts as a draft.** The preview on the edit screen renders the saved page through the same code as the public route (`renderPage`, `PageContent`), drafts included, which is how an editor sees one. It previews what is saved, not what is typed.
- **Not edited here:** the cover image, which nothing renders yet, so an edit leaves it as it was.

## Post admin (#627)

`/admin/cms/posts` lists, creates, edits, previews and deletes posts (`app/routes/admin/posts/`, `app/lib/postAdmin.server.ts`), gated like the page admin: `manage` `Post` on the layout, `create`, `update` and `delete` in each action. It shares what it can with the page admin instead of copying it: `contentAdmin.server.ts` (revisions, the slug-taken check, finding links), `contentSlug.ts`, `SlugChangeWarning`, `markdownEditorMode`, and `PostContent` for the preview, which the public post route renders too.

- **Dates are days.** The imported posts' dates are midnight UTC and shown in UTC, so the form has a "Published" box and a date field (`2013-08-25`), stored the same way. Published with the date blank is dated today in Seattle, not UTC, so an evening publish isn't dated tomorrow. Unchecking "Published" makes it a draft and drops the date; ticking it again asks for one.
- **Author and byline are two fields, and the site reads only the byline.** The author picker sets `authorUserId` (a real member; new posts default to the editor). The byline is the text shown under the title, `authorName`. Leave it blank and it is filled from the member's name _when saved_, so a later rename doesn't change old posts. The public site doesn't read `authorUserId` yet, and a post by a member has no author-archive link, because that archive is keyed by the WordPress login. Both are for when posts are credited to members properly.
- **A changed byline drops `legacyAuthorLogin`.** That login makes the byline link to `/author/:login`; with a different name, the link would credit the previous author. The login is kept while the byline stays what it was, so linking members to their imported posts (`update posts set author_user_id = ... where legacy_author_login = ...`) still works for posts nobody edited.
- **Tags and categories are picked from the existing terms**, as chips and a menu (`TermPicker`). New terms are made in the term admin (#628). The form carries them as one comma-separated string of ids, since a multi-value field has no precedent here. Taggings have no foreign key to the post, so deleting a post deletes them in the same transaction.
- **Slug changes warn and list what links to the old address.** `findLinksToPost` looks for `](/posts/slug)`, `href="/posts/slug"` and the WordPress permalink `/2011/08/slug`, which 13 imported bodies still use. Those old permalinks redirect by slug, so they break on a rename too. No redirects are left.
- **Revisions are the same as pages:** one on create, and one on a save that changes the title or body, signed by the editor.
- **No reserved slugs.** Posts live under `/posts/`, so a slug can't shadow a route.
- **The author picker uses `/api/user-search`,** which allows it for anyone who can `manage` `EventSeries` (and hosts). That is true of superadmins, the only role with `Post` today. Whoever is first given `Post` without `EventSeries` will get a 403 from the search, and the gate needs a `Post` branch.
- **Not edited here:** the cover image and the WordPress login (except as above).

## Term admin (#628)

`/admin/cms/terms` lists, creates, renames, merges and deletes tags and categories, with how many posts use each (`app/routes/admin/terms/`, `app/lib/termAdmin.server.ts`). Terms are their own ability subject, `Term`, a content subject like `Page` and `Post`, so a content-editor role can be given terms without posts.

- **Merge is the way to fix a duplicate or misspelt term.** Merging A into B tags A's posts with B, then deletes A; a post that had both keeps B once (A's tagging is dropped before the rest move, so the unique `taggings` constraint is never hit). A tag can only merge into a tag, and a category into a category, since they are shown in different places. It needs the `delete` ability as well as `update`, because it deletes a term.
- **Delete takes the term off its posts and keeps the posts**: `taggings.term_id` cascades, so no code does it. The confirmation says how many posts it is on and points at merge.
- **A term's kind is chosen when it is made and never edited.** Changing it would be a merge in disguise, and the form shows it as plain text on edit; the action ignores any `kind` it is sent.
- **A slug is unique within its kind**, so a tag and a category can both be `news`. Renaming a term and changing its slug are separate: a name change moves nothing, but a slug change breaks `/tag/old-slug` (or `/category/…`), so the form warns and lists the pages and posts that link to it, as for pages and posts. No redirect is left.
- **No revisions.** A term is a name and a slug, so there is nothing to compare or undo.

## Navigation admin (#629)

`/admin/cms/navigation` edits the site menu (`app/routes/admin/navigation/`, `app/lib/navigationAdmin.server.ts`), gated by `manage` `NavigationItem` on the layout and `create`, `update` and `delete` on each action. The menu itself is the preview: the bar at the top reads the same table and `getNavigation` on every request, so a saved change shows at once.

- **The tree is two levels, because the bar draws two**: the top level has links and submenus, and a submenu has links, headings and dividers. The admin enforces it (a submenu can't go in a submenu, a heading or divider needs one), since the table's check doesn't.
- **Reordering is Up and Down buttons, not drag and drop.** They work from the keyboard and on a phone. A move renumbers the item's siblings 0, 1, 2… before swapping, so it is right however the positions were left (the import numbers them from 0, but nothing else guarantees it), and at either end it does nothing, which a stale page can ask for. New items go at the end of their submenu.
- **An item's kind is chosen when it is added and never edited.** Turning a submenu into a link would orphan what is in it. The form shows it as text and the action takes the kind from the stored item, whatever the form sends.
- **Only a link can move to another submenu**, from its edit page ("In"); it goes to the end of the new one. A heading or divider stays where it was put and can be reordered, or removed and added again elsewhere.
- **The fields an item keeps depend on its kind**: a divider has none, a heading only a label, a submenu a label and who sees it, a link also an icon and highlight and a page or an address. The validation drops the rest, so a divider saved from a form that once had a path is stored clean, and the table's shape check (`navigation_items_shape`) is never what rejects a request.
- **A link goes to a page or to an address, chosen by a "Goes to" field.** A page link keeps working when the page is renamed (it stores the id) and may leave the label blank to show the page's title. An address is `/events/upcoming` or `https://…`; `//host` is refused, since it would leave the site without saying so. A link to a page that isn't published is allowed and left out of the menu until it is, which the list says.
- **Deleting a submenu deletes what is in it** (the foreign key cascades); the confirmation says how many entries. Deleting a link to a page keeps the page. The reverse is already refused by the table: a page the menu links to can't be deleted (see the page admin).
- **The icon list is the bar's** (`NAVIGATION_ICON_NAMES`): adding an icon means a line in `NavigationBar` and the name there, and the form offers it with no change here.

## Revisions UI (#630)

Each page and post has a history, at `/admin/cms/pages/:id/history` and `/admin/cms/posts/:id/history` (a "History" link beside the status line on the edit screen), and one screen per version beside it. The two kinds share everything but their four thin routes: `contentAdmin.server.ts` (`listRevisions`, `getRevision`, `restoreRevision`), `routes/admin/revisions.server.ts` (the loaders and the restore action, with a table of what differs per kind), `revisionDiff.ts`, and the `RevisionHistory`, `RevisionView` and `RevisionDiff` components.

- **Restore saves a new version; it never rewinds.** Putting a revision back sets the record's title and body and adds a revision, signed by the editor, so history only ever grows and a restore can itself be undone. Nothing else about the record changes: its slug, whether it is published, a post's date, author and tags. Restoring a version the record already has does nothing and says so, rather than adding a copy.
- **Seeing history, like restoring, needs `update` on the record**, since a revision of a draft is the draft. The layouts' `manage` gate still applies first.
- **Two comparisons, one default.** A version opens against the one before it (what that save changed; the first version is all added). "What restoring it would change" compares it with the record as it is now. The diff is by line (the `diff` package, `diffLines`) and a long unchanged stretch is collapsed to "N unchanged lines" with three lines of context, since most edits touch a small part of a long body. The title is shown as removed and added when it differs.
- **The list sends no bodies to the browser**; the loaders read them to compute "current" and the diff and send only the result.
- **Not recorded** is what a version shows when `authorUserId` is null: the import, or a member who has since been deleted. The two can't be told apart.
- **Only records that still exist have a history screen.** A deleted page's or post's revisions are kept in the table (see the page and post admins) but nothing lists them, since there is no record to hang the screen on. Showing and restoring deleted content is a separate feature if it's wanted.
- **A revision is only saved when the title or body changes**, so a version doesn't exist for a change to a slug, date or tag. The history says so.

## Removing the file-based content (#631)

`content/`, `app/navigation.json`, the MDX loader (`content-loader.server.ts`), the import (`contentImport.server.ts`, its backfill, `contentAuthors.json`, `wordpress-authors.ts`), `scripts/diff-content.ts` and their tests are deleted, along with the dependencies only they used (`gray-matter`, `@mdx-js/mdx`, `@mdx-js/react`, `@mdx-js/rollup`, `unist-util-visit`, `@types/hast`). `agent-docs/cms.md` describes how the content works now.

- **Markdown, not MDX.** Bodies are stored as markdown with sanitized raw HTML. MDX would let a page carry React components and JS expressions, and an editor typing into a form could break a page's render with one stray brace, or the public site with a component that throws. Everything the old pages used (embeds, tables, images) is plain HTML or markdown, and the import already turned the four JSX forms into HTML. **Rejected:** keeping MDX for pages only (two formats and two renderers for editors to learn) and compiling MDX at request time (arbitrary code from a database row).
- **Embedded components are deferred, not ruled out.** If a page ever needs something dynamic (an events list, a signup form), the way to add it is a named placeholder in the markdown that the renderer swaps for a server-rendered component from a fixed list, not MDX. Nothing needs it yet, so nothing is built.
- **Post images moved into `public/post-content/images`.** The folder was a link to `content/posts/images`; the files are now there, and URLs are unchanged.
- **The import is gone, so a fresh database starts empty.** The deploy before this change is the last that can fill the tables from files; production and staging must have run it (the `import-content` backfill) before this ships. A local development database that has not been through the import starts with no pages, posts or menu: create them in the admin, or keep the database you already have.
- **Prerender leftovers.** The build-request shortcut in the auth middleware is removed, and comments that said pages are prerendered now say they aren't. Left in place on purpose: the client-side `AccountSetupRedirect` (it may be redundant now) and `ssr.noExternal` in `vite.config.ts` (a build-output change that can't be checked without a deploy). `.pages.yml` goes with #670.

## Rich-text editor: tables and raw HTML (#677)

The rich-text mode now holds pipe tables and raw HTML, so most imported bodies open in it. One module, `app/lib/markdownEditorSchema.ts`, defines the schema, parser and serializer; both `MarkdownEditorField` and `markdownEditorMode` import it, so the check is about what the editor really does.

- **Tables** are `prosemirror-tables` nodes (cells hold one line of inline text, since a line break would end the row), parsed with markdown-it's table rule and written back as pipe tables, with column alignment. Tab, Shift-Tab and Enter move between cells. There are no add-row or add-column buttons: change a table's shape in Markdown source.
- **Raw HTML is held, not edited or rendered.** An HTML block or inline tag is an atom node holding its source text, shown as text (a labelled box, or a chip between words) and written back exactly as found. It is a text node in the editor, never live markup, so the editor can't run what an editor pastes; the public renderer's sanitizer is unchanged. To change the HTML, use Markdown source.
- **The check compares a canonical form of the rendered HTML** (`canonicalInlineHtml.ts`): text cut into runs by which marks apply (bold, italic, code, strikethrough, which link), so differences in nesting order, a doubled mark, or a link split around a bold word aren't differences. Block structure, images and attributes still are.
- **Measured on the imported content** with the locked `prosemirror-markdown` (1.14.3): 153 of 156 bodies open in rich text (37 of 38 pages, 116 of 118 posts), up from 142 (31 and 111). The three left in source are real differences, which is the safety net doing its job: `nwme-partners` has a mis-nested `**_x :_**` that the editor would write back with different bold, and `id-690` and `jilliangraham` have a bare link written with a backslash (`overview\_artist`) that the editor would unescape, changing the link's address.
- **Rejected:** a node view that renders held HTML as a live preview (an editor-controlled iframe or script inside the admin, for no gain over seeing the text), and treating any imported difference as acceptable because it "looks the same" without a rule for it.

## Open, deliberately deferred (not a principle — don't treat as settled)

A different category from the rest of this file: things the user
consciously chose _not_ to fix right now, for pragmatic reasons, not
because they concluded the current state is correct. Don't cite these as
justification for a similar choice elsewhere, and don't be surprised if the
user revisits one unprompted.

**SST bootstrap stays in `us-east-1`.** Every actual app resource (Lambda,
RDS, S3, queues) runs in `us-west-2`; SST's own bootstrap (Pulumi state
bucket + secrets) is in `us-east-1`, pinned explicitly via
`providers.aws.region` in `sst.config.ts` so local `sst` commands stop
depending on whatever region the local AWS CLI profile happens to default
to (that mismatch was the actual bug being fixed — `SecretMissingError`).
Migrating the bootstrap itself to `us-west-2` for full regional consistency
was left alone purely out of pragmatism/risk-aversion for a cosmetic
inconsistency, not because the user is fine with it long-term — they may
come back to it.

## Authorization (#605)

**Every permission check is a CASL ability; the server builds it and ships its rules to the browser.** Routes, loaders, actions and components ask the ability (`canAll`, `canOne` or `canAny`, see the next section) and never look at role names. Details in `agent-docs/authorization.md`.

- **Rules go over the wire, not roles.** The client could have rebuilt abilities from `roles`, which needs no payload change. Rejected because roles can't express relationship rules (hosting an event, a capability grant), which the event and series checks need. The current-user payload carries `abilityRules` instead. They aren't packed (`packRules`): the rule set is a handful of objects, and a plain array is validated by an ordinary zod schema.
- **`getAbility` is async and memoized per request, though only roles feed it today.** Making it async now means the event and series migration can load data into the ability without touching any call site. Whether that is a per-request preload or a per-resource check was left to the design spike, which chose per-resource (below).
- **`abilities.ts` stays free of server imports**, so the browser and the server evaluate the same rules.
- **The old `can*` helpers were not migrated in the foundation PR.** They move over, area by area, in the rest of the CASL milestone, so each move is reviewable on its own.

### Event and series abilities (#611)

**Three explicit questions, and per-resource abilities built on demand from one access policy.** The prototype behind this is `test/lib/events/eventAbility.prototype.test.ts`, which #612 deletes.

**Ask "all", "this one" or "any" by name, never with raw `can`.** CASL's bare `can("manage", "EventSeries")` means "at least one record", which reads as "may manage series" and is easy to take for "all of them". App code instead calls one of three methods on `AppAbility`, and the raw `can` is not exposed (#639 does this):

- `ability.canAll("manage", "EventSeries")`: every record of the type. True only when a rule has no conditions. This is what the admin gates, the sidebar and list and create screens ask.
- `ability.canOne("manage", "EventSeries", series)`: this record. Wraps CASL's `subject()`.
- `ability.canAny("read", "Event")`: at least one record. Rare (e.g. whether to show a "my events" link).

The client gets `<CanAll>` and `<CanOne>` in place of `<Can>`. There is one subject per type (`Event`, `EventSeries`); a host's `{ id: 5 }` rule can't satisfy a `canAll`. **Rejected:** a sentinel record such as `{ global: true }` (a forgotten `subject()` silently turns back into "any"), and two names per type (naming noise for a distinction the method already makes).

**A site-wide capability grant is a site-wide permission.** Someone holding a global `manage_events` grant gets an unconditional rule, so `canAll("manage", "EventSeries")` is true for them and they can open the admin series and events screens, where today only the admin roles can. The app doesn't create global or category grants yet, so nothing changes today; this settles what they mean when it does.

**Per-resource, not a preload of everything the user hosts.**

- Every one of the 33 `canManageEvent`/`canManageSeries` call sites checks a single resource, and none loops, so a preload would answer questions nobody asks. It would also add queries to every request by a host (the root loader builds the ability for the current-user payload), put hosted ids into the browser payload, and leave the checks that run inside a transaction (`attendance.server.ts`) reading outside it. The per-resource builder takes a `dbOrTx` so it can run on the same transaction.
- **No CASL conditions for grants or `hostReviewDefault`.** The builder already loads the event and its category, so it resolves "a grant covers the event, its series, its category or the whole site" and "the category lets hosts review" into plain rules for that one event (`can("manage", "Event")`, `can("review", "RegistrationRequest")`), as `buildReviewAbility` does today. Revisit only if a list page needs "which of these events can I manage".
- **Memoize per request and resource:** `getEventAbility(context, eventId)` and `getSeriesAbility(context, seriesId)` merge the user's role rules with the resource's. With a `dbOrTx` they don't memoize.

**The rule lives once, as data.** An `AccessPolicy` (`{ capability, scope, hostsQualify }`) says who qualifies for manage or review on one event. The ability reads it to answer for one user; `getEventReviewers` reads it to list every user, so the two can't drift. The prototype proves the abilities match today's functions, and that for everyone except site admins, being listed as a reviewer and being able to review are the same thing. Breaking the restricted-category rule on purpose makes exactly those cases fail. The site-admin bypass stays an explicit exception that the enumeration leaves out, as today (mailing every superadmin on every application is not wanted).

**Done in #612:** `canManageEvent`, `canManageSeries`, `canReviewEvent`, `canReviewApplication` and `buildReviewAbility` are gone. `app/lib/events/eventAbility.server.ts` holds the builders, and `getEventReviewers` reads the same policy. The old test file moved to `test/lib/events/eventAbility.server.test.ts` with every scenario kept. Two details worth knowing: the rules for one event are conditioned on the record (`{ id }` for `Event` and `EventSeries`, `{ eventId }` for `RegistrationRequest`) so a host's rule can't answer `canAll`; and `buildAbility(user)` now reads the user's _site-wide_ capability grants (one small query per request), which is what lets a global `manage_events` holder into the admin series screens.

**Done in #613:** `canViewOnlineDetails` is the `read` `OnlineDetails` rule in the per-event ability (manage, or a confirmed registration; admins and site-wide `manage_events` holders hold it for every event). `canViewAttendanceHistory` is `withAttendanceHistoryRules` in `attendance.server.ts`, called only from `members/detail.tsx`; roles give admins `read AttendanceHistory`, and the builder adds it for anyone hosting an event or series. A site-wide `manage_events` grant does not give it, as before.
