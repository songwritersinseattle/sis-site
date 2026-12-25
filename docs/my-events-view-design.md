# Design: "My Events" view for members

Design decisions for a page where a member can see their own event
registrations. Implementation is tracked separately in #51; the aggregate
`.ics` calendar feed is its own stretch issue (#52) and out of scope here.

## Scope

This view covers rows in the `registrations` table (`confirmed` /
`waitlisted` / `cancelled` — attendee RSVPs), plus **pending**
`registrationRequests` (performer/showcase applications awaiting review).

Only `pending` requests are pulled in, not the full `registrationRequests`
lifecycle (`pending` / `accepted` / `rejected` / `withdrawn`):

- An **accepted** request always gets a matching `registrations` row
  (`status: "confirmed"`, `requestId` set — see `addPerformerToRoster` in
  `roster.server.ts`), so it already shows up via the registrations half of
  this view. Surfacing the request too would show the same event twice.
- **Rejected** and **withdrawn** requests have no further action available
  and, unlike a cancelled RSVP, were never something the member had —
  there's less value in carrying them as history here. They stay
  visible only on the event detail page for now; this can be revisited if
  members ask for it.

Pending requests are read-only detail otherwise (no cancel action beyond
withdraw, described below) and reuse the "pending review" framing
`PendingApplicationPanel` already established on the event detail page,
rather than inventing new copy.

## Location

**`/my-events`**, a standalone top-level route (`app/routes/my-events/`,
its own `requireAuthMiddleware`) rather than a tab under `/my-account`.
Manual testing on the first pass of this page found "My Account" reads as
account/profile settings, not a personal events dashboard — nesting it
there buried a page members will likely visit often behind an unrelated
section. It gets its own entry in the account dropdown in
`NavigationBar.tsx` (alongside "My account" and "Log out"), and `/events`
links to it for discoverability when signed in (see Layout, and
`events/index.tsx`).

## Layout

Single page, two sections in this order:

1. **Upcoming** — sorted ascending by date (soonest first)
2. **Past** — sorted descending by date (most recent first)

The upcoming/past split is the primary grouping, using the same cutoff
`events/index.tsx` already uses (whether the event's `endsAt` has passed;
see `eventClock.ts`). A pending request sorts into whichever
section its event's date falls into, same as a registration — most will be
Upcoming, but a request that's still pending after its event's date has
passed (host never got to it) is exactly the kind of thing a member should
be able to see, not something to special-case away.

Status (confirmed/waitlisted/cancelled/pending) is a secondary, per-row
indicator rather than its own set of sections — splitting into subsections
per status would be more structure than the data needs for what's usually
a handful of rows.

Each row shows:

- Event title (via `effectiveEventInfoFromEvent`, so series-backed events
  resolve the same way they do everywhere else), date/time
  (`formatEventDate`/`formatEventTime`), and tier name
- A status badge, reusing the copy `RsvpButton`'s `ACTIVE_STATUS_CONFIG`
  already established — "✓ You're going!" (confirmed, green) / "You're on
  the waitlist" (yellow) / "Cancelled" (muted gray, new) — plus "Pending
  review" (new; distinct color, e.g. blue, so it doesn't get confused with
  the yellow waitlisted badge) for a pending request row
- A cancel action for active (confirmed/waitlisted) registration rows and a
  withdraw action for pending request rows, both in the Upcoming section
  only — cancelled/rejected/withdrawn rows and all Past rows are read-only
  history
- If the event itself was cancelled by the host (`events.status ===
"cancelled"`), show that distinctly from the member's own RSVP/request
  status (e.g. "Event cancelled" instead of a cancel/withdraw action) so
  the two kinds of "cancelled" aren't conflated

Empty state: "You haven't RSVP'd to any events yet" with a link to
`/events`, shown per-section if only one of Upcoming/Past is empty, or once
if both are.

**Cancelled RSVPs are hidden by default.** Manual testing found that a
cancelled row sitting in the Upcoming list by default reads as clutter —
it's history a member might occasionally want ("did I actually cancel
that?"), not something worth showing every visit. A "Show cancelled RSVPs"
`Switch` (`app/components/Switch.tsx`, a small `radix-ui` `Switch.Root` +
`Switch.Thumb` wrapper — Radix was already a dependency, used elsewhere for
`Dialog`/`Collapsible`/`Tabs`/`NavigationMenu`, so this follows the same
pattern rather than a plain checkbox) sits next to the page heading,
persists as a real on/off toggle for the session (plain `useState`, not a
URL param — this is a low-stakes display preference, not something worth
deep-linking to) and is hidden entirely when there's nothing cancelled to
reveal. Each section with hidden rows still shows a one-line "N cancelled
RSVP(s) hidden" note so it's clear there's more to see. This only ever
affects `registrations` rows with `status: "cancelled"` — pending requests
have no equivalent hidden-by-default state.

`EventRegistrationRow` (`app/routes/my-events/components/`) is built on the
same `EventCardShell` + `EVENT_CARD_DATE_LINE_CLASSNAME` /
`EVENT_CARD_TITLE_CLASSNAME` foundation `EventCard` (used by
`events/index.tsx`) and `UpcomingShowcases` already share, rather than a
one-off `Box`. The shell's `href` prop is left unset here (unlike
`EventCard`, which wraps the whole card in a link) because the aside
contains an interactive cancel/withdraw button — nesting a `<button>`
inside an `<a>` is invalid HTML — so the title itself is a `Link` instead.
This was the right level to consolidate at: the shell + shared classNames
give both cards the same visual language without forcing `EventCard`'s
capacity-focused `aside` prop to also accommodate a status
badge/cancel-button shape it was never designed for.

## Data

`rsvp.server.ts` already has `getUserRegistrations(eventId, userId)`, scoped
to a single event. This view needs the inverse — one user, all events —
so issue #51 will add something like:

```ts
export async function getUserRegistrationsWithEvents(
  userId: string,
  dbOrTx: DbOrTx = db,
): Promise<UserEventRegistration[]>;
```

joining `registrations` → `events` → `eventSeries` (left join, for the
series-vs-standalone title/category resolution `effectiveEventInfoFromEvent`
needs) → `registrationTiers` (for the tier name shown per row), filtered to
`registrations.userId = userId`. No date filtering in the query itself —
fetch everything and split into Upcoming/Past in the loader, same as the
"today" comparison used elsewhere, so there's one place doing that
comparison rather than duplicating it in SQL and JS.

Alongside it, a matching query for pending requests:

```ts
export async function getUserPendingRequestsWithEvents(
  userId: string,
  dbOrTx: DbOrTx = db,
): Promise<UserEventRequest[]>;
```

filtered to `registrationRequests.userId = userId AND status = "pending"`,
joined the same way. The loader merges both result sets into one list per
section (Upcoming/Past), sorted by date — there's no need to reconcile them
further than that, since an accepted request never appears in the pending
query (its status has moved on) and so can't collide with its own
resulting registration row.

## Cancel/withdraw actions

Reuse existing server functions as-is via route actions — no new
mutation logic needed:

- `cancelRsvp(registrationId, userId)` for a confirmed/waitlisted
  registration row
- `withdrawRequest(requestId, userId)` for a pending request row (already
  used by `events/detail.tsx`)

The confirmation-dialog UX already established in `RsvpButton` (a
destructive `ConfirmDialog`) should carry over for both, for consistency,
even though these rows live in a list rather than next to a single RSVP
widget.

## Homepage teaser

`MyUpcomingEvents` (`app/components/`) shows up to 3 upcoming
confirmed/waitlisted registrations + pending requests on the homepage,
above `UpcomingShowcases`, visible only when logged in.

The homepage (`/`) is prerendered at build time (see
`react-router.config.ts`), so per-visitor data can't come from the route
loader — it'd get baked into the static HTML for whoever happened to build
it. `MyUpcomingEvents` follows the same client-fetch-after-mount pattern
`UpcomingShowcases` already uses for the same reason: `useCurrentUser()`
resolves the session client-side, then a `useEffect` hits a small new
`/api/my-upcoming-events` endpoint. Unlike `UpcomingShowcases` (relevant to
every visitor, so it always renders its section with a loading/empty
state), this is a personalized bonus widget — it renders nothing at all
until it knows the visitor is logged in _and_ has upcoming events, rather
than showing a section that might immediately disappear once the fetch
resolves.

The endpoint excludes cancelled registrations and host-cancelled events
(a homepage teaser has no room for "you cancelled this" or "this got
cancelled" framing — that nuance belongs on the full `/my-events` page)
and caps results at 3, sorted soonest-first.

Card styling reuses `EventCardShell` again (the whole card is a link here,
unlike `EventRegistrationRow` — no cancel action, so nothing needs the
aside slot) plus a small shared `RSVP_STATUS_BADGE` map
(`app/lib/events/rsvpStatusBadge.ts`) extracted out of
`EventRegistrationRow` once a third consumer needed the same
confirmed/waitlisted/pending copy and colors.
