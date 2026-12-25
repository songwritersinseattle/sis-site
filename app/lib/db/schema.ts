import { relations, sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { pgAttachmentTables } from "@ballast-js/attachments/pg/drizzle";
import { pgWorkClaimsTable } from "@ballast-js/jobs/pg/claims";
import { user, userRoles } from "./authSchema";
export * from "./authSchema";

// ---------------------------------------------------------------------------
// Event categories (e.g. "Showcase", "Open Mic", "Workshop")
// ---------------------------------------------------------------------------

export const eventCategories = pgTable("event_categories", {
  id: integer().primaryKey().generatedByDefaultAsIdentity(),
  name: text().notNull(),
  slug: text().notNull().unique(),
  description: text(),
  color: text(),
  // Whether a plain event/series host can review (approve/reject) this
  // category's approval-required-tier applications, or whether that needs
  // the separate `review_applications` capability (~/lib/db/schema.ts's
  // capabilityGrants, or the site-wide showcase_request_admin/superadmin
  // roles) — see #181. Showcase categories set this to "restricted" since
  // they have a dedicated reviewer role distinct from hosting.
  hostReviewDefault: text()
    .notNull()
    .default("allowed")
    .$type<"allowed" | "restricted">(),
  createdAt: timestamp({ mode: "date" }).defaultNow().notNull(),
  updatedAt: timestamp({ mode: "date" })
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
});

// ---------------------------------------------------------------------------
// Category-defined custom fields (e.g. "Set Length", "Equipment" for Showcase)
// ---------------------------------------------------------------------------

export const categoryFields = pgTable(
  "category_fields",
  {
    id: integer().primaryKey().generatedByDefaultAsIdentity(),
    categoryId: integer()
      .notNull()
      .references(() => eventCategories.id),
    slug: text().notNull(),
    label: text().notNull(),
    description: text(),
    fieldType: text().notNull().default("text").$type<"text" | "textarea">(),
    sortOrder: integer().notNull().default(0),
    createdAt: timestamp({ mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp({ mode: "date" })
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    unique().on(t.categoryId, t.slug),
    unique().on(t.categoryId, t.sortOrder),
  ],
);

// ---------------------------------------------------------------------------
// Registration tiers per category (e.g. Performer, Attendee)
// ---------------------------------------------------------------------------

export const registrationTiers = pgTable(
  "registration_tiers",
  {
    id: integer().primaryKey().generatedByDefaultAsIdentity(),
    categoryId: integer()
      .notNull()
      .references(() => eventCategories.id),
    name: text().notNull(),
    slug: text().notNull(),
    requiresApproval: boolean().notNull().default(false),
    isPublic: boolean().notNull().default(true),
    // Name this tier's confirmed people on event cards (#561). See
    // cardPeople.server.ts for who gets to see them.
    showNamesOnCards: boolean().notNull().default(false),
    sortOrder: integer().notNull().default(0),
    createdAt: timestamp({ mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp({ mode: "date" })
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    unique().on(t.categoryId, t.slug),
    unique().on(t.categoryId, t.sortOrder),
  ],
);

// ---------------------------------------------------------------------------
// Registration tier fields — database-driven questions an applicant answers
// when applying to an approval-required tier (#171 follow-up). Same shape as
// categoryFields above (an admin-defined field-definition list rendered by
// the same generic FieldInputs component), scoped to a tier instead of a
// category since different tiers can need entirely different questions.
//
// This is the first of three levels (registrationTierFields → the category's
// own copy, seriesTierFields → a series' copy, eventTierFields → an event's
// copy — see the comment above eventTierFields below for why there are
// three) that otherwise have a byte-identical column body — tierFieldColumns
// below is spread into all three so they can't silently drift from each
// other.
// ---------------------------------------------------------------------------

const tierFieldColumns = {
  slug: text().notNull(),
  label: text().notNull(),
  description: text(),
  fieldType: text().notNull().default("text").$type<"text" | "textarea">(),
  // Marks this field as filling a system role the app needs regardless of
  // which tier it's on: "name" is used for roster/admin table display and
  // the applicant's name in host-contact emails, "email" for spam-checking
  // and CC'ing the applicant, "url" for the clickable link the public
  // "Performing" list shows. An admin UI convention (exactly one of each
  // per tier), not a DB constraint — every other field renders as a plain
  // generic answer with no special handling.
  role: text().$type<"name" | "email" | "url" | null>(),
  required: boolean().notNull().default(true),
  sortOrder: integer().notNull().default(0),
  createdAt: timestamp({ mode: "date" }).defaultNow().notNull(),
  updatedAt: timestamp({ mode: "date" })
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
};

export const registrationTierFields = pgTable(
  "registration_tier_fields",
  {
    id: integer().primaryKey().generatedByDefaultAsIdentity(),
    tierId: integer()
      .notNull()
      .references(() => registrationTiers.id, { onDelete: "cascade" }),
    ...tierFieldColumns,
  },
  (t) => [unique().on(t.tierId, t.slug), unique().on(t.tierId, t.sortOrder)],
);

// ---------------------------------------------------------------------------
// Event series (recurring schedules or a template for standalone events)
// ---------------------------------------------------------------------------

export const eventSeries = pgTable(
  "event_series",
  {
    id: integer().primaryKey().generatedByDefaultAsIdentity(),
    name: text().notNull(),
    slug: text().unique(),
    categoryId: integer().references(() => eventCategories.id),
    description: text(),
    isPublic: boolean().notNull().default(true),
    isActive: boolean().notNull().default(true),
    // The series' schedule (#415): when it meets, as wall-clock values in
    // `timeZone`. Null times mean no schedule is set yet, so a new event can't
    // be created from the series.
    startTime: time(),
    endTime: time(),
    // IANA zone the series' wall-clock times and recurrence dates are
    // expressed in (#389). New events copy it at creation.
    timeZone: text().notNull().default("America/Los_Angeles"),
    // Recurrence pattern; `recurrenceFreq` null means the series doesn't
    // recur. Read through `seriesRecurrence` in lib/events/schedule.ts, which
    // also builds the RRULE that rrule-temporal evaluates.
    recurrenceFreq: text({ enum: ["weekly", "monthly"] }),
    recurrenceWeekday: text(), // two-letter day code, e.g. "SA"
    recurrenceOrdinal: smallint(), // 1–4 or -1 (last); monthly only
    recurrenceInterval: smallint().notNull().default(1),
    // Fixes which weeks/months are "in phase" when the interval is above 1.
    recurrenceAnchorDate: date({ mode: "string" }),
    recurrenceUntil: date({ mode: "string" }), // inclusive
    location: jsonb().$type<Record<string, unknown>>(),
    // Join link and free-text instructions (meeting ID, passcode, dial-in) for
    // a virtual or hybrid event (#387). Only shown to people with a confirmed
    // registration and to hosts/admins, never on public pages — see
    // the `read` `OnlineDetails` rule in lib/events/eventAbility.server.ts. An event's own value overrides the
    // series', same as `location`.
    onlineUrl: text(),
    onlineInstructions: text(),
    customFields: jsonb().$type<Record<string, string | null>>(),
    createdAt: timestamp({ mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp({ mode: "date" })
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  () => [
    // coalesce: a CHECK that evaluates to NULL (a missing weekday or ordinal
    // makes `in (...)` NULL) passes, which would let incomplete rules in.
    check(
      "event_series_recurrence_shape",
      sql.raw(`coalesce((
        recurrence_freq is null
          and recurrence_weekday is null
          and recurrence_ordinal is null
          and recurrence_anchor_date is null
          and recurrence_until is null
          and recurrence_interval = 1
      ) or (
        recurrence_weekday in ('MO','TU','WE','TH','FR','SA','SU')
        and recurrence_interval >= 1
        and (recurrence_interval = 1 or recurrence_anchor_date is not null)
        and (
          (recurrence_freq = 'weekly' and recurrence_ordinal is null)
          or (recurrence_freq = 'monthly' and recurrence_ordinal in (1, 2, 3, 4, -1))
        )
      ), false)`),
    ),
  ],
);

// ---------------------------------------------------------------------------
// Series schedule history
// ---------------------------------------------------------------------------

export const seriesScheduleHistory = pgTable("series_schedule_history", {
  id: integer().primaryKey().generatedByDefaultAsIdentity(),
  seriesId: integer()
    .notNull()
    .references(() => eventSeries.id),
  rrule: text(),
  changedAt: timestamp({ mode: "date" }).defaultNow().notNull(),
  changedBy: text(),
});

// ---------------------------------------------------------------------------
// Events (materialized instances — from a series RRULE or standalone)
//
// An event gets its category one of two ways, and exactly one of them: it
// either belongs to a series (and inherits that series' category) or it's a
// standalone event carrying its own categoryId. The check constraint below
// enforces that — never both, never neither — so every event resolves to
// exactly one category's fields and registration tiers.
// ---------------------------------------------------------------------------

export const events = pgTable(
  "events",
  {
    id: integer().primaryKey().generatedByDefaultAsIdentity(),
    seriesId: integer().references(() => eventSeries.id),
    categoryId: integer().references(() => eventCategories.id),
    originalDate: text().notNull(),
    status: text()
      .notNull()
      .default("scheduled")
      .$type<"scheduled" | "cancelled" | "rescheduled">(),
    title: text(),
    description: text(),
    // IANA zone the event happens in: copied from the series at creation,
    // overridable per event (#389). The instants below are the source of
    // truth; this is the zone to read them in (local date, wall-clock times).
    timeZone: text().notNull().default("America/Los_Angeles"),
    startsAt: timestamp({ mode: "date", withTimezone: true }).notNull(),
    endsAt: timestamp({ mode: "date", withTimezone: true }).notNull(),
    location: jsonb().$type<Record<string, unknown>>(),
    // Overrides the series' value when set (see eventSeries.onlineUrl).
    onlineUrl: text(),
    onlineInstructions: text(),
    customFields: jsonb().$type<Record<string, string | null>>(),
    registrationOpen: boolean().notNull().default(true),
    // Lets a host or admin turn off the comment thread on an individual
    // event's page (#148) — e.g. for a sensitive event, or one that's
    // attracting spam/abuse. Existing comments stay visible (and reportable/
    // moderatable); this only blocks posting new ones. Mirrors
    // registrationOpen's "boolean directly on the event row" shape rather
    // than a separate table, since it's the same kind of single per-event
    // toggle.
    commentsEnabled: boolean().notNull().default(true),
    // Lets a host or admin keep a not-yet-announced event out of public
    // listings/pages (#226) while they're still finalizing details, then
    // flip it visible once ready. Mirrors eventSeries.isPublic's name and
    // semantics, just scoped to a single event rather than a whole series —
    // this is what actually gates a standalone event, since a series-backed
    // event only inherits visibility from its series for discovery
    // surfaces, never for the event's own detail page (see events/detail.tsx).
    // Defaults false (hidden), matching Meetup's create-as-draft-then-
    // publish workflow — a brand new event starts as a draft until a host
    // explicitly publishes it from the manage page's Publish tab. An
    // occurrence materialized from an already-live series is the one
    // exception: seriesEventDefaultsForInsert explicitly carries forward
    // that series' own isPublic instead of relying on this default, so an
    // ongoing public show's future dates don't go dark on their own.
    isPublic: boolean().notNull().default(false),
    // Set the moment a host/admin clicks "Announce this event"
    // (events/manage.tsx's announceEvent action, #66) — matches Meetup's
    // manual-announce workflow rather than an automatic sweep. Doubles as
    // the idempotency guard against a double-click (the action does a
    // conditional UPDATE ... WHERE newEventAnnouncedAt IS NULL) and as
    // what the UI shows ("Announced on ..."). Distinct from isPublic
    // itself: an event can flip isPublic false→true→false any number of
    // times, but should only ever be announced once.
    newEventAnnouncedAt: timestamp({ mode: "date" }),
    createdAt: timestamp({ mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp({ mode: "date" })
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    unique().on(t.seriesId, t.originalDate),
    // Written with bare column names on purpose, matching this project's
    // SQLite-era convention: interpolating the column objects would emit
    // table-qualified references, which isn't needed in Postgres (a real
    // ALTER TABLE ADD CONSTRAINT rather than a table rebuild) but is
    // harmless to keep consistent.
    check(
      "events_series_xor_category",
      sql.raw(`(series_id is null) <> (category_id is null)`),
    ),
  ],
);

// ---------------------------------------------------------------------------
// Event hosts (users granted management access to a specific event)
// ---------------------------------------------------------------------------

export const eventHosts = pgTable(
  "event_hosts",
  {
    id: integer().primaryKey().generatedByDefaultAsIdentity(),
    eventId: integer()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp({ mode: "date" }).defaultNow().notNull(),
  },
  (t) => [unique().on(t.eventId, t.userId)],
);

// ---------------------------------------------------------------------------
// Event series hosts (users granted management access to every event in a
// series, without needing to be added as a host of each event individually)
// ---------------------------------------------------------------------------

export const eventSeriesHosts = pgTable(
  "event_series_hosts",
  {
    id: integer().primaryKey().generatedByDefaultAsIdentity(),
    seriesId: integer()
      .notNull()
      .references(() => eventSeries.id, { onDelete: "cascade" }),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp({ mode: "date" }).defaultNow().notNull(),
  },
  (t) => [unique().on(t.seriesId, t.userId)],
);

// ---------------------------------------------------------------------------
// Capability grants — an explicit-override authorization layer alongside
// (not replacing) the site-wide userRoles and the plain-membership
// eventHosts/eventSeriesHosts tables (#181, #269). A row grants `capability`
// to `userId` at some scope narrower than "site-wide admin": globally, for
// every event in a category, for every event in a series, or for one event.
// Read via ~/lib/events/eventAbility.server, whose per-event and per-series
// abilities also layer in the structural fallback that plain event/
// series host membership confers the same rights by default — this table
// only needs a row for the exceptions to (or extensions of) that default.
// ---------------------------------------------------------------------------

export const CAPABILITIES = ["review_applications", "manage_events"] as const;
export type Capability = (typeof CAPABILITIES)[number];

export const CAPABILITY_GRANT_SCOPE_TYPES = [
  "global",
  "category",
  "series",
  "event",
] as const;
export type CapabilityGrantScopeType =
  (typeof CAPABILITY_GRANT_SCOPE_TYPES)[number];

export const capabilityGrants = pgTable(
  "capability_grants",
  {
    id: integer().primaryKey().generatedByDefaultAsIdentity(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    capability: text().notNull().$type<Capability>(),
    scopeType: text().notNull().$type<CapabilityGrantScopeType>(),
    // Null only when scopeType is "global" — otherwise the eventCategories/
    // eventSeries/events id this grant is scoped to. Not a foreign key:
    // which table it references depends on scopeType, so referential
    // integrity here is the read side's job (eventAbility.server.ts),
    // same tradeoff registrationTierFields.role's field-role pointer makes.
    scopeId: integer(),
    createdAt: timestamp({ mode: "date" }).defaultNow().notNull(),
  },
  (t) => [unique().on(t.userId, t.capability, t.scopeType, t.scopeId)],
);

// ---------------------------------------------------------------------------
// Notification preference overrides — a row only exists when a user has
// explicitly chosen a value that differs from the notification type's
// default (see ~/lib/notifications for the type registry, which declares
// each type's defaultEnabled). Absence of a row means "use the type's
// default" — this lets a type default to either on or off without needing
// to backfill a row per user when the type is introduced. See
// ~/lib/notifications.server for the read/write helpers built on this table.
// ---------------------------------------------------------------------------

export const notificationOverrides = pgTable(
  "notification_overrides",
  {
    id: integer().primaryKey().generatedByDefaultAsIdentity(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    notificationType: text().notNull(),
    enabled: boolean().notNull().default(false),
    createdAt: timestamp({ mode: "date" }).defaultNow().notNull(),
  },
  (t) => [unique().on(t.userId, t.notificationType)],
);

// ---------------------------------------------------------------------------
// Default tier settings for a series (capacity per tier)
// ---------------------------------------------------------------------------

export const seriesTierDefaults = pgTable(
  "series_tier_defaults",
  {
    id: integer().primaryKey().generatedByDefaultAsIdentity(),
    seriesId: integer()
      .notNull()
      .references(() => eventSeries.id),
    tierId: integer()
      .notNull()
      .references(() => registrationTiers.id),
    defaultCapacity: integer(),
    // Cents. Null means free. Overridable per event via eventTierSettings.price.
    defaultPrice: integer(),
  },
  (t) => [unique().on(t.seriesId, t.tierId)],
);

// ---------------------------------------------------------------------------
// Per-event tier capacity and open/closed settings
// ---------------------------------------------------------------------------

export const eventTierSettings = pgTable(
  "event_tier_settings",
  {
    id: integer().primaryKey().generatedByDefaultAsIdentity(),
    eventId: integer()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    tierId: integer()
      .notNull()
      .references(() => registrationTiers.id),
    capacity: integer(),
    registrationOpen: boolean().notNull().default(true),
    // Cents. Null falls back to seriesTierDefaults.defaultPrice (and that
    // being null means free), same fallback shape as capacity.
    price: integer(),
  },
  (t) => [unique().on(t.eventId, t.tierId)],
);

// ---------------------------------------------------------------------------
// A series' own copy of its category's tiers' registrationTierFields (#178)
// — seeded from the category when the series is created (see
// tiers.server.ts's copyCategoryTierFieldsToSeries) and independently
// edited from then on, so one recurring series can permanently diverge from
// its category's default questions without affecting any other series or
// the category itself.
// ---------------------------------------------------------------------------

export const seriesTierFields = pgTable(
  "series_tier_fields",
  {
    id: integer().primaryKey().generatedByDefaultAsIdentity(),
    seriesId: integer()
      .notNull()
      .references(() => eventSeries.id, { onDelete: "cascade" }),
    tierId: integer()
      .notNull()
      .references(() => registrationTiers.id, { onDelete: "cascade" }),
    ...tierFieldColumns,
  },
  (t) => [
    unique().on(t.seriesId, t.tierId, t.slug),
    unique().on(t.seriesId, t.tierId, t.sortOrder),
  ],
);

// ---------------------------------------------------------------------------
// An event's own copy of its tier's application/RSVP fields (#178) — seeded
// at event-materialization time from its series' seriesTierFields, or a
// standalone event's category-level registrationTierFields (see
// tiers.server.ts's copySeriesTierFieldsToEvent /
// copyCategoryTierFieldsToEvent), and independently edited from then on.
// This is what every apply/RSVP flow actually reads — there's no
// override/fallback resolution at read time, since the copy already
// happened at creation.
// ---------------------------------------------------------------------------

export const eventTierFields = pgTable(
  "event_tier_fields",
  {
    id: integer().primaryKey().generatedByDefaultAsIdentity(),
    eventId: integer()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    tierId: integer()
      .notNull()
      .references(() => registrationTiers.id, { onDelete: "cascade" }),
    ...tierFieldColumns,
  },
  (t) => [
    unique().on(t.eventId, t.tierId, t.slug),
    unique().on(t.eventId, t.tierId, t.sortOrder),
  ],
);

// ---------------------------------------------------------------------------
// Registration requests (for approval-gated tiers, e.g. performer requests)
// ---------------------------------------------------------------------------

export const registrationRequests = pgTable("registration_requests", {
  id: integer().primaryKey().generatedByDefaultAsIdentity(),
  eventId: integer()
    .notNull()
    .references(() => events.id),
  tierId: integer()
    .notNull()
    .references(() => registrationTiers.id),
  userId: text().references(() => user.id),
  status: text()
    .notNull()
    .default("pending")
    .$type<"pending" | "accepted" | "rejected" | "withdrawn">(),
  additionalInfo: jsonb(),
  notes: text(),
  // The card an applicant to a priced, approval-required tier saved via a
  // SetupIntent at apply time (#171) — held without charging until a host
  // decides, then charged off-session on approval. Same
  // collect-now/charge-later shape as registrations.stripePaymentMethodId
  // (#156/#158), just keyed to the request instead of a registration since
  // one doesn't exist yet while the application is pending.
  stripePaymentMethodId: text(),
  // Set at apply time if the applicant entered a valid coupon code (#see
  // coupons.server.ts's resolveCouponForCheckout, which also consumes the
  // coupon's redemption slot right then) — not re-validated at approval
  // time, so the discount is honored even if the coupon is later
  // deactivated or its redemption pool fills up from other uses.
  couponId: integer().references(() => coupons.id, { onDelete: "set null" }),
  discountAmount: integer(),
  createdAt: timestamp({ mode: "date" }).defaultNow().notNull(),
  updatedAt: timestamp({ mode: "date" })
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
});

// ---------------------------------------------------------------------------
// Registrations — confirmed roster entries
// ---------------------------------------------------------------------------

// "awaiting_payment" is a hold on a priced tier while its Stripe PaymentIntent
// is outstanding — see #124 (checkout flow, which creates it) and #123 (this
// webhook, which resolves it to "confirmed" or "cancelled"). `expiresAt` is
// only set on an "awaiting_payment" row (see #125, docs/capacity-holds-design.md)
// — it's when the hold stops counting toward capacity and becomes fair game
// for the #125 sweep to release.
//
// `stripePaymentMethodId` is only ever set on a "waitlisted" row on a priced
// tier (see #156/#158) — the card saved via a SetupIntent at waitlist-join
// time, charged off-session on promotion instead of at signup time, since a
// waitlist can outlive how long Stripe will hold an authorization.

export const registrations = pgTable(
  "registrations",
  {
    id: integer().primaryKey().generatedByDefaultAsIdentity(),
    eventId: integer()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    tierId: integer()
      .notNull()
      .references(() => registrationTiers.id),
    userId: text()
      .notNull()
      .references(() => user.id),
    requestId: integer().references(() => registrationRequests.id, {
      onDelete: "set null",
    }),
    status: text()
      .notNull()
      .default("confirmed")
      .$type<"confirmed" | "waitlisted" | "cancelled" | "awaiting_payment">(),
    expiresAt: timestamp({ mode: "date" }),
    stripePaymentMethodId: text(),
    // Answers to the tier's database-driven registrationTierFields (#174,
    // extending #171's mechanism to plain RSVP tiers) — same
    // RegistrationAdditionalInfo shape as registrationRequests.additionalInfo
    // above, though preferredDate stays unused here since RSVPs don't go
    // through the apply flow.
    additionalInfo: jsonb(),
    notes: text(),
    // Set at RSVP time (rsvp.server.ts) or copied over from
    // registrationRequests at approval time (roster.server.ts) if a coupon
    // was applied — discountAmount is the cents actually discounted, kept
    // here (rather than only on payments) since a 100%-off registration has
    // no payments row at all.
    couponId: integer().references(() => coupons.id, { onDelete: "set null" }),
    discountAmount: integer(),
    // Attendance is orthogonal to `status` (the lifecycle) and only
    // meaningful on "confirmed" rows (#473), so it gets its own nullable
    // columns — null means not yet recorded. "not_coming" is a justified,
    // communicated absence (Meetup's "Not coming"); "no_show" is an
    // unjustified one. Strictly 1:1 with a registration, since an event is
    // a single occurrence.
    attendance: text().$type<"attended" | "no_show" | "not_coming">(),
    attendanceRecordedAt: timestamp({ mode: "date" }),
    attendanceRecordedBy: text().references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp({ mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp({ mode: "date" })
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    // Only active (non-cancelled) registrations need to be unique per
    // (event, tier, user) — a cancelled row is left in place as a record of
    // the withdrawal, and re-registering inserts a fresh row rather than
    // reactivating the old one.
    uniqueIndex("registrations_active_unique")
      .on(t.eventId, t.tierId, t.userId)
      .where(sql`${t.status} != 'cancelled'`),
  ],
);

// ---------------------------------------------------------------------------
// Payments — Stripe PaymentIntent tracking for paid registrations, plus
// payments an organizer recorded by hand (cash, check)
// ---------------------------------------------------------------------------

export const payments = pgTable(
  "payments",
  {
    id: integer().primaryKey().generatedByDefaultAsIdentity(),
    registrationId: integer()
      .notNull()
      .references(() => registrations.id),
    // How the money arrived. Everything that goes through checkout is
    // "stripe"; the others are payments an organizer recorded by hand for
    // someone who paid outside the site (#369). Only a Stripe payment has a
    // PaymentIntent — see the check constraint below.
    method: text()
      .notNull()
      .default("stripe")
      .$type<"stripe" | "cash" | "check" | "other">(),
    stripePaymentIntentId: text().unique(),
    // The organizer who recorded a manual payment; null for Stripe payments.
    recordedByUserId: text().references(() => user.id),
    amount: integer().notNull(),
    currency: text().notNull().default("usd"),
    status: text()
      .notNull()
      .default("pending")
      .$type<
        "pending" | "succeeded" | "failed" | "refunded" | "partially_refunded"
      >(),
    refundedAmount: integer().notNull().default(0),
    stripeRefundId: text(),
    createdAt: timestamp({ mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp({ mode: "date" })
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  () => [
    check(
      "payments_stripe_iff_payment_intent",
      sql.raw(`(method = 'stripe') = (stripe_payment_intent_id is not null)`),
    ),
  ],
);

// ---------------------------------------------------------------------------
// Coupons — percent/fixed-cents discounts on a paid tier's registration fee.
// Global by default; seriesId/eventId optionally narrow it to one series or
// one specific event (mutually exclusive — enforced by the check constraint
// below and, redundantly, in the admin action). maxRedemptions is a hard
// lifetime cap: registrations.couponId/registrationRequests.couponId rows
// count toward it even after the registration is cancelled or refunded, so
// a coupon's redemption slot is consumed once, permanently, the moment it's
// first attached (see coupons.server.ts's countCouponUsage). active lets an
// admin turn a code off without deleting its usage history.
// ---------------------------------------------------------------------------

export const coupons = pgTable(
  "coupons",
  {
    id: integer().primaryKey().generatedByDefaultAsIdentity(),
    // Stored normalized (trimmed + uppercased) by coupons.server.ts's
    // normalizeCouponCode — this column is a plain unique text index, so
    // normalization has to happen in app code, not the DB.
    code: text().notNull().unique(),
    discountType: text().notNull().$type<"percent" | "fixed_cents">(),
    // percent: 1-100. fixed_cents: cents, clamped to the tier's price at
    // redemption time (see computeDiscountAmount).
    discountValue: integer().notNull(),
    seriesId: integer().references(() => eventSeries.id, {
      onDelete: "cascade",
    }),
    eventId: integer().references(() => events.id, { onDelete: "cascade" }),
    maxRedemptions: integer(),
    active: boolean().notNull().default(true),
    createdAt: timestamp({ mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp({ mode: "date" })
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  () => [
    check(
      "coupons_scope_not_both",
      sql.raw(`not (series_id is not null and event_id is not null)`),
    ),
  ],
);

// ---------------------------------------------------------------------------
// Donations — one-off Stripe PaymentIntents from the public /donations page.
// Unrelated to event registration: no userId (donors aren't required to be
// logged in) and no capacity/refund machinery, just a record of what came
// in (#129, migrated off PayPal, which never tracked donations server-side
// at all).
// ---------------------------------------------------------------------------

export const donations = pgTable("donations", {
  id: integer().primaryKey().generatedByDefaultAsIdentity(),
  stripePaymentIntentId: text().notNull().unique(),
  amount: integer().notNull(),
  currency: text().notNull().default("usd"),
  status: text()
    .notNull()
    .default("pending")
    .$type<"pending" | "succeeded" | "failed">(),
  donorEmail: text(),
  createdAt: timestamp({ mode: "date" }).defaultNow().notNull(),
  updatedAt: timestamp({ mode: "date" })
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
});

// ---------------------------------------------------------------------------
// Calendar feed tokens — one opaque secret per member, letting a calendar
// app subscribe to that member's aggregate .ics feed by URL (#52) without a
// login session, which a calendar client can't perform.
// ---------------------------------------------------------------------------

export const calendarFeedTokens = pgTable("calendar_feed_tokens", {
  id: integer().primaryKey().generatedByDefaultAsIdentity(),
  userId: text()
    .notNull()
    .unique()
    .references(() => user.id, { onDelete: "cascade" }),
  token: text().notNull().unique(),
  createdAt: timestamp({ mode: "date" }).defaultNow().notNull(),
});

// ---------------------------------------------------------------------------
// Event comments — member discussion posts on an event's page (#53).
// ---------------------------------------------------------------------------

// "pending" exists for a future automated pre-publish check to hold a
// comment back before it's ever shown — nothing sets it today (#55, an
// Akismet-based version of this, was decided against; see that issue for
// why). "hidden" is a moderator's after-the-fact removal (#144) of a
// comment that was previously visible. Both differ from a hard delete: the
// row (and its author attribution) stays, just not rendered publicly.
//
// `parentCommentId` mirrors Meetup's reply-to-a-specific-comment threading —
// null for a top-level comment, otherwise the comment it's a reply to.
// Cascades on delete like eventId/userId above: comments aren't normally
// hard-deleted (moderation uses moderationStatus "hidden" instead), but a
// user-account deletion cascades through their comments, and this keeps a
// reply from being orphaned with a dangling parent reference when that
// happens.

export const eventComments = pgTable("event_comments", {
  id: integer().primaryKey().generatedByDefaultAsIdentity(),
  eventId: integer()
    .notNull()
    .references(() => events.id, { onDelete: "cascade" }),
  userId: text()
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  parentCommentId: integer().references((): AnyPgColumn => eventComments.id, {
    onDelete: "cascade",
  }),
  body: text().notNull(),
  moderationStatus: text()
    .notNull()
    .default("visible")
    .$type<"visible" | "pending" | "hidden">(),
  createdAt: timestamp({ mode: "date" }).defaultNow().notNull(),
  updatedAt: timestamp({ mode: "date" })
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
});

export const eventCommentsRelations = relations(eventComments, ({ one }) => ({
  author: one(user, {
    fields: [eventComments.userId],
    references: [user.id],
  }),
  event: one(events, {
    fields: [eventComments.eventId],
    references: [events.id],
  }),
}));

// ---------------------------------------------------------------------------
// Conversations — a private message thread (Milestone 6, #194). Only
// two-party conversations are created today (no group-messaging UI yet), but
// the shape below doesn't bake that limit in: membership lives in the
// separate conversationParticipants table below rather than as fixed
// participant columns here, so a future group thread is just a
// conversationParticipants row per member, no schema change needed.
// ---------------------------------------------------------------------------

export const conversations = pgTable(
  "conversations",
  {
    id: integer().primaryKey().generatedByDefaultAsIdentity(),
    // Set when this thread is a response to a classified ad (#205): a pair
    // of members has one general thread (null) plus one per ad. It's also
    // what lets a member whose profile is hidden be messaged about an ad
    // they posted. If the ad is deleted the thread is kept, unlinked.
    classifiedAdId: integer().references(() => classifiedAds.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp({ mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp({ mode: "date" })
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (t) => [index("conversations_classified_ad_id_idx").on(t.classifiedAdId)],
);

// ---------------------------------------------------------------------------
// Conversation participants — membership rows for the conversations table
// above (Milestone 6, #194). messages.senderParticipantId points at a row
// here rather than directly at conversations+user, so a message's
// conversation and sender are both recovered through a single FK.
// ---------------------------------------------------------------------------

export const conversationParticipants = pgTable(
  "conversation_participants",
  {
    id: integer().primaryKey().generatedByDefaultAsIdentity(),
    conversationId: integer()
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp({ mode: "date" }).defaultNow().notNull(),
  },
  (t) => [unique().on(t.conversationId, t.userId)],
);

// ---------------------------------------------------------------------------
// Messages — individual messages within a conversation (Milestone 6, #194).
// `senderParticipantId` identifies both the sender and (via that row's
// conversationId) the conversation, so there's no separate conversationId
// column here to drift out of sync with it. Read status lives in the
// separate messageReads table below rather than a column here, since a
// group thread can have more than one other participant to read a message —
// see that table's comment. Messages aren't edited after sending, so unlike
// eventComments there's no updatedAt/edit history — only createdAt.
// ---------------------------------------------------------------------------

export const messages = pgTable("messages", {
  id: integer().primaryKey().generatedByDefaultAsIdentity(),
  senderParticipantId: integer()
    .notNull()
    .references(() => conversationParticipants.id, { onDelete: "cascade" }),
  body: text().notNull(),
  createdAt: timestamp({ mode: "date" }).defaultNow().notNull(),
});

// ---------------------------------------------------------------------------
// Message reads — per-participant read receipts (Milestone 6, #194). A row's
// existence means that participant has read that message; there's nothing
// to represent for "unread", so unlike messages.readAt in an earlier version
// of this schema, this doesn't need a nullable timestamp column on messages
// — no row is the unread state. Scoped to conversationParticipants (not
// directly to user) so a read receipt is tied to that user's membership in
// this specific conversation, matching how senderParticipantId identifies a
// message's sender above. Nothing stops a sender's own message from getting
// a row here (e.g. if the UI marks a sender's own messages read for
// consistency), but nothing requires it either — the messages
// table doesn't depend on it existing.
// ---------------------------------------------------------------------------

export const messageReads = pgTable(
  "message_reads",
  {
    id: integer().primaryKey().generatedByDefaultAsIdentity(),
    messageId: integer()
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    participantId: integer()
      .notNull()
      .references(() => conversationParticipants.id, { onDelete: "cascade" }),
    readAt: timestamp({ mode: "date" }).defaultNow().notNull(),
  },
  (t) => [unique().on(t.messageId, t.participantId)],
);

// ---------------------------------------------------------------------------
// User restrictions — an admin narrowing what one member may do without
// suspending their whole account (Milestone 6, #201). A row's existence means
// the restriction is in force; lifting it deletes the row. `restriction` is
// one of USER_RESTRICTIONS (only "messaging" today), a string rather than a
// per-restriction boolean column on `user` so a future restriction (e.g.
// commenting, #144) is just a new value, not a schema change. Distinct from
// `user.banned`, which is the all-or-nothing account suspension.
// ---------------------------------------------------------------------------

export const USER_RESTRICTIONS = ["messaging", "classifieds"] as const;
export type UserRestriction = (typeof USER_RESTRICTIONS)[number];

export const userRestrictions = pgTable(
  "user_restrictions",
  {
    id: integer().primaryKey().generatedByDefaultAsIdentity(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    restriction: text().$type<UserRestriction>().notNull(),
    reason: text(),
    createdAt: timestamp({ mode: "date" }).defaultNow().notNull(),
  },
  (t) => [unique().on(t.userId, t.restriction)],
);

// ---------------------------------------------------------------------------
// Content (CMS 2, #620): static pages, blog posts, tags and categories, their
// revisions, and the site navigation. They replaced the MDX files under
// content/ and app/navigation.json (#631). Bodies are markdown, rendered by
// ~/lib/trustedMarkdown (#621).
// ---------------------------------------------------------------------------

export const pages = pgTable("pages", {
  id: integer().primaryKey().generatedByDefaultAsIdentity(),
  // The path segment: /about is slug "about". Unique, and what navigation
  // items link to by id, so renaming one doesn't break a menu.
  slug: text().notNull().unique(),
  title: text().notNull(),
  body: text().notNull().default(""),
  // An unpublished page is a draft: only editors see it.
  published: boolean().notNull().default(true),
  showTableOfContents: boolean().notNull().default(false),
  // The page's or post's lead image, as the filename it had in the
  // WordPress export ("Wanz.jpg"): it sits in the images folder beside the
  // content, like the images in the body. Null for none.
  coverImage: text(),
  createdAt: timestamp({ mode: "date" }).defaultNow().notNull(),
  updatedAt: timestamp({ mode: "date" })
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
});

export const posts = pgTable(
  "posts",
  {
    id: integer().primaryKey().generatedByDefaultAsIdentity(),
    slug: text().notNull().unique(),
    title: text().notNull(),
    body: text().notNull().default(""),
    // Null is a draft. The date a post shows and sorts by.
    publishedAt: timestamp({ mode: "date" }),
    // The member who wrote it, when the post is linked to one. Set null (not
    // cascade) when they go: the post stays.
    authorUserId: text().references(() => user.id, { onDelete: "set null" }),
    // The page's or post's lead image, as the filename it had in the
    // WordPress export ("Wanz.jpg"): it sits in the images folder beside the
    // content, like the images in the body. Null for none.
    coverImage: text(),
    // The byline for an author with no account (or whose account isn't
    // linked yet): shown when authorUserId is null, and also what a guest
    // post written in the admin carries. Set for every imported post from the
    // WordPress display name, so a post keeps its credit whether or not its
    // author ever joins.
    authorName: text(),
    // The WordPress login the post was imported under ("charseawell"): an
    // identifier, not a display name, kept so authors can be linked to
    // accounts later (`update posts set author_user_id = ... where
    // legacy_author_login = ...`).
    legacyAuthorLogin: text(),
    createdAt: timestamp({ mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp({ mode: "date" })
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (t) => [index("posts_published_at_idx").on(t.publishedAt)],
);

export const TERM_KINDS = ["tag", "category"] as const;
export type TermKind = (typeof TERM_KINDS)[number];

export const terms = pgTable(
  "terms",
  {
    id: integer().primaryKey().generatedByDefaultAsIdentity(),
    kind: text().$type<TermKind>().notNull(),
    slug: text().notNull(),
    name: text().notNull(),
  },
  (t) => [
    unique("terms_kind_slug_unique").on(t.kind, t.slug),
    check("terms_kind_valid", sql.raw(`kind in ('tag', 'category')`)),
  ],
);

// What a term is attached to. Polymorphic (recordType + recordId, no foreign
// key on the record) so pages can be tagged later without another table; the
// cost is that deleting a post must delete its taggings in the same
// transaction. Only posts are tagged today.
export const TAGGABLE_TYPES = ["post"] as const;
export type TaggableType = (typeof TAGGABLE_TYPES)[number];

export const taggings = pgTable(
  "taggings",
  {
    id: integer().primaryKey().generatedByDefaultAsIdentity(),
    recordType: text().$type<TaggableType>().notNull(),
    recordId: integer().notNull(),
    termId: integer()
      .notNull()
      .references(() => terms.id, { onDelete: "cascade" }),
  },
  (t) => [
    unique("taggings_record_term_unique").on(
      t.recordType,
      t.recordId,
      t.termId,
    ),
    index("taggings_term_idx").on(t.termId),
    check("taggings_record_type_valid", sql.raw(`record_type in ('post')`)),
  ],
);

// A snapshot of a page's or post's title and body each time it is saved, so
// an edit can be compared and undone. Polymorphic like taggings, and kept
// when the record is deleted.
export const REVISION_TYPES = ["page", "post"] as const;
export type RevisionType = (typeof REVISION_TYPES)[number];

export const contentRevisions = pgTable(
  "content_revisions",
  {
    id: integer().primaryKey().generatedByDefaultAsIdentity(),
    recordType: text().$type<RevisionType>().notNull(),
    recordId: integer().notNull(),
    title: text().notNull(),
    body: text().notNull(),
    // Who saved it. Null for the import, and once that member is gone.
    authorUserId: text().references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp({ mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    index("content_revisions_record_idx").on(
      t.recordType,
      t.recordId,
      t.createdAt,
    ),
    check(
      "content_revisions_record_type_valid",
      sql.raw(`record_type in ('page', 'post')`),
    ),
  ],
);

export const NAVIGATION_ITEM_KINDS = [
  "link",
  "submenu",
  "divider",
  "heading",
] as const;
export type NavigationItemKind = (typeof NAVIGATION_ITEM_KINDS)[number];

// Who sees a navigation item: everyone, or only signed-in members.
export const NAVIGATION_AUDIENCES = ["everyone", "members"] as const;
export type NavigationAudience = (typeof NAVIGATION_AUDIENCES)[number];

// The site menu as a tree: top-level items have no parent, a submenu's
// entries point at it. `position` orders siblings.
export const navigationItems = pgTable(
  "navigation_items",
  {
    id: integer().primaryKey().generatedByDefaultAsIdentity(),
    // Deleting a submenu deletes what is in it.
    parentId: integer().references((): AnyPgColumn => navigationItems.id, {
      onDelete: "cascade",
    }),
    position: integer().notNull(),
    kind: text().$type<NavigationItemKind>().notNull(),
    // The text shown. A link to a page may leave it null to show the page's
    // title; a divider has none.
    label: text(),
    // A link goes to a page (by id, so renaming it doesn't break the menu) or
    // to a raw path or address, never both. Restrict, not cascade or set
    // null: deleting a page that the menu links to must be refused, not
    // silently drop or blank the entry.
    pageId: integer().references(() => pages.id, { onDelete: "restrict" }),
    path: text(),
    audience: text().$type<NavigationAudience>().notNull().default("everyone"),
    // A name from the icons the navigation bar knows (a code list, not a
    // table), shown beside the label.
    icon: text(),
    // Bold, in the brand colour: the one link a menu is partly there to promote.
    highlight: boolean().notNull().default(false),
  },
  (t) => [
    index("navigation_items_parent_position_idx").on(t.parentId, t.position),
    check(
      "navigation_items_kind_valid",
      sql.raw(`kind in ('link', 'submenu', 'divider', 'heading')`),
    ),
    check(
      "navigation_items_audience_valid",
      sql.raw(`audience in ('everyone', 'members')`),
    ),
    // coalesce: a CHECK that evaluates to NULL passes.
    check(
      "navigation_items_shape",
      sql.raw(`coalesce((
        (kind = 'link' and ((page_id is not null) <> (path is not null))
          and (page_id is not null or label is not null))
        or (kind in ('submenu', 'heading') and label is not null
          and page_id is null and path is null)
        or (kind = 'divider' and label is null and page_id is null
          and path is null)
      ), false)`),
    ),
  ],
);

// ---------------------------------------------------------------------------
// Impersonations (#654) — a superadmin viewing the site as another member.
// One row per session, written when it starts and closed when it ends. The
// session itself is deleted when it stops, so this is the only record of who
// viewed as whom. The ids are deliberately not foreign keys: the trail has to
// outlive either account. A row whose `endedAt` is empty ended no later than
// `expiresAt` (the session expired, or was cut off by signing out elsewhere).
// ---------------------------------------------------------------------------

export const impersonations = pgTable(
  "impersonations",
  {
    id: integer().primaryKey().generatedByDefaultAsIdentity(),
    /** better-auth's session id for the impersonation session. */
    sessionId: text().notNull(),
    adminUserId: text().notNull(),
    targetUserId: text().notNull(),
    startedAt: timestamp({ mode: "date" }).defaultNow().notNull(),
    expiresAt: timestamp({ mode: "date" }).notNull(),
    endedAt: timestamp({ mode: "date" }),
  },
  (t) => [
    unique("impersonations_session_id_unique").on(t.sessionId),
    index().on(t.targetUserId),
    index().on(t.adminUserId),
  ],
);

// ---------------------------------------------------------------------------
// Profile links — a member's social media, music and website links, shown on
// their profile page to whoever user.profileVisibility lets see it. Any
// number per member, in the order they chose. Which site a link is for is
// worked out from its address (~/lib/profileLinks), not stored.
// ---------------------------------------------------------------------------

export const profileLinks = pgTable(
  "profile_links",
  {
    id: integer().primaryKey().generatedByDefaultAsIdentity(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    url: text().notNull(),
    // Optional link text, shown instead of the platform name or hostname.
    label: text(),
    sortOrder: integer().notNull(),
    createdAt: timestamp({ mode: "date" }).defaultNow().notNull(),
  },
  (t) => [unique().on(t.userId, t.sortOrder)],
);

// ---------------------------------------------------------------------------
// Banners — admin-authored notices shown at the top of the home page (#453),
// replacing the old hardcoded welcome/scam-warning boxes. `audience` decides
// who sees one ("everyone" includes logged-out visitors, who can't dismiss
// since there's no account to remember it on). A banner shows while `active`
// and now is inside the optional [startsAt, endsAt) window. Editing a banner
// never resurfaces it for someone who dismissed it — publish a new banner
// for that. A banner_dismissals row's existence means that user dismissed
// that banner; it's kept (not deleted) so a member's history page can still
// show what they dismissed.
// ---------------------------------------------------------------------------

export const BANNER_VARIANTS = ["info", "warning"] as const;
export type BannerVariant = (typeof BANNER_VARIANTS)[number];

export const BANNER_AUDIENCES = ["members", "everyone"] as const;
export type BannerAudience = (typeof BANNER_AUDIENCES)[number];

export const banners = pgTable("banners", {
  id: integer().primaryKey().generatedByDefaultAsIdentity(),
  title: text(),
  // Markdown, rendered with ~/components/ui/Markdown.
  body: text().notNull(),
  variant: text().$type<BannerVariant>().notNull().default("info"),
  audience: text().$type<BannerAudience>().notNull().default("members"),
  dismissible: boolean().notNull().default(true),
  active: boolean().notNull().default(true),
  startsAt: timestamp({ mode: "date" }),
  endsAt: timestamp({ mode: "date" }),
  sortOrder: integer().notNull().default(0),
  createdAt: timestamp({ mode: "date" }).defaultNow().notNull(),
  updatedAt: timestamp({ mode: "date" })
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
});

export const bannerDismissals = pgTable(
  "banner_dismissals",
  {
    bannerId: integer()
      .notNull()
      .references(() => banners.id, { onDelete: "cascade" }),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    dismissedAt: timestamp({ mode: "date" }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.bannerId, t.userId] })],
);

// ---------------------------------------------------------------------------
// Classified ads — member-posted listings (gear for sale, lessons offered,
// bandmates wanted, etc.) for the Classifieds page (Milestone 7). Categories
// are admin-managed rows in classified_categories, not a fixed set. `status`
// is "open" while the ad is live, "fulfilled" once the poster marks it done
// (sold, filled), and "expired" when it ages out. Expiry is stored as a
// status rather than derived so the poster's history page can still show it.
// ---------------------------------------------------------------------------

export const classifiedCategories = pgTable("classified_categories", {
  id: integer().primaryKey().generatedByDefaultAsIdentity(),
  name: text().notNull().unique(),
  sortOrder: integer().notNull().default(0),
  createdAt: timestamp({ mode: "date" }).defaultNow().notNull(),
  updatedAt: timestamp({ mode: "date" })
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
});

/** How long a classified ad stays open before it expires (#206). */
export const CLASSIFIED_AD_LIFETIME_DAYS = 30;

/** When an ad posted or renewed at `from` lapses. */
export function classifiedAdExpiresAt(from: Date = new Date()): Date {
  return new Date(from.getTime() + CLASSIFIED_AD_LIFETIME_DAYS * 86_400_000);
}

/**
 * An open ad can only be renewed this close to its expiry; renewing earlier
 * would just push the date out by however long since it was posted.
 */
export const CLASSIFIED_AD_RENEWAL_WINDOW_DAYS = 7;

/** An open ad whose expiry is at or before this can be renewed at `now`. */
export function classifiedAdRenewalCutoff(now: Date = new Date()): Date {
  return new Date(
    now.getTime() + CLASSIFIED_AD_RENEWAL_WINDOW_DAYS * 86_400_000,
  );
}

/** When an ad expiring at `expiresAt` becomes renewable. */
export function classifiedAdRenewableFrom(expiresAt: Date): Date {
  return new Date(
    expiresAt.getTime() - CLASSIFIED_AD_RENEWAL_WINDOW_DAYS * 86_400_000,
  );
}

/**
 * How long before an ad expires its poster is emailed a reminder (#490). It's
 * inside the renewal window above, so the reminder's link can always renew.
 */
export const CLASSIFIED_AD_REMINDER_DAYS = 3;

/** An open ad expiring at or before this, and after `now`, is due a reminder. */
export function classifiedAdReminderCutoff(now: Date = new Date()): Date {
  return new Date(now.getTime() + CLASSIFIED_AD_REMINDER_DAYS * 86_400_000);
}

export const CLASSIFIED_STATUSES = ["open", "fulfilled", "expired"] as const;
export type ClassifiedStatus = (typeof CLASSIFIED_STATUSES)[number];

export const classifiedAds = pgTable(
  "classified_ads",
  {
    id: integer().primaryKey().generatedByDefaultAsIdentity(),
    posterId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: text().notNull(),
    // Markdown, rendered with ~/components/ui/Markdown.
    description: text().notNull(),
    // restrict: a category that still has ads can't be deleted out from
    // under them — admins must reassign or remove the ads first.
    categoryId: integer()
      .notNull()
      .references(() => classifiedCategories.id, { onDelete: "restrict" }),
    status: text().$type<ClassifiedStatus>().notNull().default("open"),
    // When an open ad lapses (#206): a scheduled job flips it to "expired"
    // once this passes, and the poster can renew it for another term.
    expiresAt: timestamp({ mode: "date" })
      .notNull()
      .$defaultFn(() => classifiedAdExpiresAt()),
    createdAt: timestamp({ mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp({ mode: "date" })
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index("classified_ads_poster_id_idx").on(t.posterId),
    index("classified_ads_status_created_at_idx").on(t.status, t.createdAt),
    index("classified_ads_status_expires_at_idx").on(t.status, t.expiresAt),
    index("classified_ads_category_id_idx").on(t.categoryId),
    check(
      "classified_ads_status_valid",
      sql.raw(
        `status in (${CLASSIFIED_STATUSES.map((s) => `'${s}'`).join(", ")})`,
      ),
    ),
  ],
);

// ---------------------------------------------------------------------------
// Stored files, in the style of Rails' ActiveStorage (#483). A `blob` is one
// file in our uploads bucket; an `attachment` hangs a blob off any kind of
// record under a name ("photos" on a classified ad), in a position. Anything
// that takes uploads goes through this rather than keeping a bare URL.
//
// Uploads are direct from the browser: the server creates the blob row and a
// presigned URL, the browser PUTs the file to S3, and attaching the blob to a
// record verifies it with S3 first (see ~/lib/attachments.server). A blob that
// never gets attached is unattached and can be purged.
//
// `recordType`/`recordId` are a polymorphic reference with no foreign key, so
// a new attachable kind of record needs no migration; the price is that
// deleting a record must also purge its attachments (purgeAttachments).
// ---------------------------------------------------------------------------

export const { blobs, attachments, blobVariants } = pgAttachmentTables(
  // Only the member who uploaded a blob can attach it. Null once that member
  // is deleted: a file attached to someone else's record (a banner an admin
  // uploaded for an event) outlives them; one nothing is attached to is
  // purged by the unattached-blobs sweep.
  text().references(() => user.id, { onDelete: "set null" }),
);

// ---------------------------------------------------------------------------
// Reports — a member flagging something for admin review, one table for
// every kind of reportable thing (#207). `kind` says what was reported and
// which target column is set; each target has its own nullable foreign key
// rather than a bare (type, id) pair, so deleting the target still cascades
// its reports away and the database still enforces that they point at
// something real. `resolved` flips to true once an admin has acted on or
// dismissed it, and moderation queues only show unresolved ones. A member
// can report a given target once (the unique index per target column; NULLs
// count as distinct, so each index only constrains its own kind).
//
// A "message" report is about one message and a "conversation" report about a
// whole thread (#200, moved here in #492), so a member can report both and
// they are separate rows. A message report doesn't store its conversation:
// that's derived through the message.
//
// Adding a kind: add it to REPORT_KINDS, add its target column (with its
// foreign key, unique index and a case in the check below), and add its
// descriptor in ~/lib/reports.server.
//
// An "event_comment" report (#144, moved here in #493) stays unresolved until
// an admin acts on the comment. Comments are soft-deleted, so unlike ads and
// messages, deleting one doesn't cascade its reports away; resolving them is
// explicit.
// ---------------------------------------------------------------------------

export const REPORT_KINDS = [
  "classified_ad",
  "message",
  "conversation",
  "event_comment",
] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

export const reports = pgTable(
  "reports",
  {
    id: integer().primaryKey().generatedByDefaultAsIdentity(),
    kind: text().$type<ReportKind>().notNull(),
    classifiedAdId: integer().references(() => classifiedAds.id, {
      onDelete: "cascade",
    }),
    eventCommentId: integer().references(() => eventComments.id, {
      onDelete: "cascade",
    }),
    messageId: integer().references(() => messages.id, {
      onDelete: "cascade",
    }),
    conversationId: integer().references(() => conversations.id, {
      onDelete: "cascade",
    }),
    reporterId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    reason: text(),
    resolved: boolean().notNull().default(false),
    createdAt: timestamp({ mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    check(
      "reports_kind_valid",
      sql.raw(`kind in (${REPORT_KINDS.map((k) => `'${k}'`).join(", ")})`),
    ),
    // Each kind has exactly its own target column set.
    check(
      "reports_target_matches_kind",
      sql`(${t.kind} = 'classified_ad') = (${t.classifiedAdId} is not null)
        and (${t.kind} = 'message') = (${t.messageId} is not null)
        and (${t.kind} = 'conversation') = (${t.conversationId} is not null)
        and (${t.kind} = 'event_comment') = (${t.eventCommentId} is not null)`,
    ),
    unique().on(t.classifiedAdId, t.reporterId),
    unique().on(t.messageId, t.reporterId),
    unique().on(t.conversationId, t.reporterId),
    unique().on(t.eventCommentId, t.reporterId),
    index("reports_resolved_idx").on(t.resolved),
  ],
);

// ---------------------------------------------------------------------------
// Work claims — which unit of work a sweep or job has taken (#508, #517), so
// two overlapping runs can't both do it and one that died can be retried. A
// unit is identified by (scope, key): the scope names the sweep or job, the
// key includes whatever makes it "this time" (a classified ad's reminder for
// this term is keyed by the ad and its expiry, so a renewed ad's next term is
// a new unit). A claim with a `leaseUntil` can be taken over once that has
// passed and it isn't completed ("at least once"); one without can't ("at most
// once", unless released). ~/lib/workClaims.server is the only code that
// writes it, through @ballast-js/jobs/pg/claims; see agent-docs/sweeps.md.
// ---------------------------------------------------------------------------

export const workClaims = pgWorkClaimsTable();

export const userRolesRelations = relations(userRoles, ({ one }) => ({
  user: one(user, { fields: [userRoles.userId], references: [user.id] }),
}));

export const eventHostsRelations = relations(eventHosts, ({ one }) => ({
  user: one(user, { fields: [eventHosts.userId], references: [user.id] }),
}));

export const eventSeriesHostsRelations = relations(
  eventSeriesHosts,
  ({ one }) => ({
    user: one(user, {
      fields: [eventSeriesHosts.userId],
      references: [user.id],
    }),
  }),
);

export const capabilityGrantsRelations = relations(
  capabilityGrants,
  ({ one }) => ({
    user: one(user, {
      fields: [capabilityGrants.userId],
      references: [user.id],
    }),
  }),
);

export const conversationsRelations = relations(
  conversations,
  ({ one, many }) => ({
    participants: many(conversationParticipants),
    // The ad this thread is about, if it still exists (#205).
    classifiedAd: one(classifiedAds, {
      fields: [conversations.classifiedAdId],
      references: [classifiedAds.id],
    }),
  }),
);

export const conversationParticipantsRelations = relations(
  conversationParticipants,
  ({ one, many }) => ({
    user: one(user, {
      fields: [conversationParticipants.userId],
      references: [user.id],
    }),
    conversation: one(conversations, {
      fields: [conversationParticipants.conversationId],
      references: [conversations.id],
    }),
    // The messages this participant sent.
    messages: many(messages),
  }),
);

export const messagesRelations = relations(messages, ({ one }) => ({
  // The sender, as a participant of the conversation (and through it, a user).
  sender: one(conversationParticipants, {
    fields: [messages.senderParticipantId],
    references: [conversationParticipants.id],
  }),
}));

export const classifiedCategoriesRelations = relations(
  classifiedCategories,
  ({ many }) => ({ ads: many(classifiedAds) }),
);

export const classifiedAdsRelations = relations(classifiedAds, ({ one }) => ({
  poster: one(user, {
    fields: [classifiedAds.posterId],
    references: [user.id],
  }),
  category: one(classifiedCategories, {
    fields: [classifiedAds.categoryId],
    references: [classifiedCategories.id],
  }),
}));

export const eventsRelations = relations(events, ({ one }) => ({
  series: one(eventSeries, {
    fields: [events.seriesId],
    references: [eventSeries.id],
  }),
  category: one(eventCategories, {
    fields: [events.categoryId],
    references: [eventCategories.id],
  }),
}));

export const eventSeriesRelations = relations(eventSeries, ({ one }) => ({
  category: one(eventCategories, {
    fields: [eventSeries.categoryId],
    references: [eventCategories.id],
  }),
}));

export const registrationsRelations = relations(
  registrations,
  ({ one, many }) => ({
    event: one(events, {
      fields: [registrations.eventId],
      references: [events.id],
    }),
    tier: one(registrationTiers, {
      fields: [registrations.tierId],
      references: [registrationTiers.id],
    }),
    request: one(registrationRequests, {
      fields: [registrations.requestId],
      references: [registrationRequests.id],
    }),
    user: one(user, {
      fields: [registrations.userId],
      references: [user.id],
    }),
    payments: many(payments),
  }),
);

export const paymentsRelations = relations(payments, ({ one }) => ({
  registration: one(registrations, {
    fields: [payments.registrationId],
    references: [registrations.id],
  }),
}));

export const userRelations = relations(user, ({ many }) => ({
  roles: many(userRoles),
}));
