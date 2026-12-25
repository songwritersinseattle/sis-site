import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  lt,
  ne,
  notExists,
  or,
  sql,
  exists,
} from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import {
  eventCategories,
  events,
  eventSeries,
  payments,
  registrations,
  registrationTiers,
  user,
} from "~/lib/db/schema";
import { notYetEnded } from "~/lib/events/eventClock";
import { eventCategoryIdSql } from "~/lib/events/eventSql";

type RegistrationValues = typeof registrations.$inferInsert;
type RegistrationStatus = (typeof registrations.$inferSelect)["status"];

// id tiebreaker: createdAt alone can tie under Postgres.
const oldestFirst = [asc(registrations.createdAt), asc(registrations.id)];

// A registration can have several payments rows over time (e.g. a declined
// charge followed by a successful one); the latest wins.
const latestPayment = { orderBy: desc(payments.id), limit: 1 } as const;

const confirmedForTier = (eventId: number, tierId: number) =>
  and(
    eq(registrations.eventId, eventId),
    eq(registrations.tierId, tierId),
    eq(registrations.status, "confirmed"),
  );

// ── one registration ──────────────────────────────────────────────────────────

export async function findRegistrationById(db: ReadDb, id: number) {
  return db.query.registrations.findFirst({
    where: eq(registrations.id, id),
  });
}

/** The user's registration for this event and tier, unless cancelled. */
export async function findActiveRegistration(
  db: ReadDb,
  eventId: number,
  tierId: number,
  userId: string,
) {
  return db.query.registrations.findFirst({
    where: and(
      eq(registrations.eventId, eventId),
      eq(registrations.tierId, tierId),
      eq(registrations.userId, userId),
      ne(registrations.status, "cancelled"),
    ),
  });
}

/** A confirmed registration of the user's for this event, in any tier. */
export async function findConfirmedRegistration(
  db: ReadDb,
  eventId: number,
  userId: string,
) {
  return db.query.registrations.findFirst({
    where: and(
      eq(registrations.eventId, eventId),
      eq(registrations.userId, userId),
      eq(registrations.status, "confirmed"),
    ),
  });
}

// ── lists of registrations ────────────────────────────────────────────────────

/** Every registration of the user's for this event, cancelled ones included. */
export async function listRegistrationsOfUserForEvent(
  db: ReadDb,
  eventId: number,
  userId: string,
) {
  return db.query.registrations.findMany({
    where: and(
      eq(registrations.eventId, eventId),
      eq(registrations.userId, userId),
    ),
  });
}

export async function listActiveRegistrationsOfEvent(
  db: ReadDb,
  eventId: number,
) {
  return db.query.registrations.findMany({
    where: and(
      eq(registrations.eventId, eventId),
      ne(registrations.status, "cancelled"),
    ),
  });
}

/** Checkout holds whose time ran out before `now`. */
export async function listExpiredHolds(db: ReadDb, now: Date) {
  return db.query.registrations.findMany({
    where: and(
      eq(registrations.status, "awaiting_payment"),
      isNotNull(registrations.expiresAt),
      lt(registrations.expiresAt, now),
    ),
  });
}

/** The waitlist for this event and tier, first in line first. */
export async function listWaitlisted(
  db: ReadDb,
  eventId: number,
  tierId: number,
) {
  return db.query.registrations.findMany({
    where: and(
      eq(registrations.eventId, eventId),
      eq(registrations.tierId, tierId),
      eq(registrations.status, "waitlisted"),
    ),
    orderBy: asc(registrations.createdAt),
  });
}

/** Live holds with a saved card that have no payment row yet, oldest first. */
export async function listUnchargedHolds(
  db: ReadDb,
  eventId: number,
  tierId: number,
  now: Date,
) {
  return db.query.registrations.findMany({
    where: and(
      eq(registrations.eventId, eventId),
      eq(registrations.tierId, tierId),
      eq(registrations.status, "awaiting_payment"),
      gt(registrations.expiresAt, now),
      isNotNull(registrations.stripePaymentMethodId),
      notExists(
        db
          .select({ one: sql`1` })
          .from(payments)
          .where(eq(payments.registrationId, registrations.id)),
      ),
    ),
    orderBy: asc(registrations.createdAt),
  });
}

/** Each (event, tier) with a waitlist, among events still to happen. */
export async function listWaitlistedEventTiers(db: ReadDb, now: Date) {
  return db
    .selectDistinct({
      eventId: registrations.eventId,
      tierId: registrations.tierId,
    })
    .from(registrations)
    .innerJoin(events, eq(events.id, registrations.eventId))
    .where(
      and(
        eq(registrations.status, "waitlisted"),
        ne(events.status, "cancelled"),
        notYetEnded(now),
      ),
    );
}

// ── people on an event ────────────────────────────────────────────────────────

/** Confirmed registrations for a check-in sheet, with names. */
export async function listCheckInRows(db: ReadDb, eventId: number) {
  return db.query.registrations.findMany({
    columns: { id: true, attendance: true },
    with: {
      user: { columns: { name: true } },
      tier: { columns: { name: true } },
    },
    where: and(
      eq(registrations.eventId, eventId),
      eq(registrations.status, "confirmed"),
    ),
    orderBy: oldestFirst,
  });
}

/** The confirmed roster of a tier across events, with application and payment status. */
export async function listRosterRows(
  db: ReadDb,
  eventIds: number[],
  tierId: number,
) {
  return db.query.registrations.findMany({
    with: {
      request: { columns: { additionalInfo: true } },
      payments: { columns: { status: true }, ...latestPayment },
    },
    where: and(
      inArray(registrations.eventId, eventIds),
      eq(registrations.tierId, tierId),
      eq(registrations.status, "confirmed"),
    ),
    orderBy: oldestFirst,
  });
}

/** Confirmed and waitlisted registrants of a tier, with contact and latest payment. */
export async function listRegistrantRows(
  db: ReadDb,
  eventId: number,
  tierId: number,
) {
  return db.query.registrations.findMany({
    columns: {
      id: true,
      userId: true,
      status: true,
      additionalInfo: true,
      notes: true,
    },
    with: {
      user: { columns: { name: true, email: true } },
      payments: {
        columns: {
          id: true,
          status: true,
          method: true,
          amount: true,
          stripePaymentIntentId: true,
        },
        ...latestPayment,
      },
    },
    where: and(
      eq(registrations.eventId, eventId),
      eq(registrations.tierId, tierId),
      inArray(registrations.status, ["confirmed", "waitlisted"]),
    ),
    orderBy: oldestFirst,
  });
}

export async function listConfirmedWithUserName(
  db: ReadDb,
  eventId: number,
  tierId: number,
) {
  return db.query.registrations.findMany({
    with: { user: { columns: { id: true, name: true } } },
    where: confirmedForTier(eventId, tierId),
    orderBy: oldestFirst,
  });
}

/** Confirmed registrations across every tier, with each user's contact. */
export async function listConfirmedWithUserContact(
  db: ReadDb,
  eventId: number,
) {
  return db.query.registrations.findMany({
    with: { user: { columns: { id: true, name: true, email: true } } },
    where: and(
      eq(registrations.eventId, eventId),
      eq(registrations.status, "confirmed"),
    ),
  });
}

/** Names of confirmed registrants of these events and tiers, oldest first. */
export async function listConfirmedNames(
  db: ReadDb,
  eventIds: number[],
  tierIds: number[],
) {
  return db
    .select({
      eventId: registrations.eventId,
      tierId: registrations.tierId,
      name: user.name,
    })
    .from(registrations)
    .innerJoin(user, eq(user.id, registrations.userId))
    .where(
      and(
        inArray(registrations.eventId, eventIds),
        inArray(registrations.tierId, tierIds),
        eq(registrations.status, "confirmed"),
      ),
    )
    .orderBy(...oldestFirst);
}

export async function listRegistrationUserIds(
  db: ReadDb,
  registrationIds: number[],
) {
  return db
    .select({ registrationId: registrations.id, userId: user.id })
    .from(registrations)
    .innerJoin(user, eq(user.id, registrations.userId))
    .where(inArray(registrations.id, registrationIds));
}

// ── one user's registrations ──────────────────────────────────────────────────

/** Status per tier for every registration of an event. */
export async function listTierStatusesOfEvent(db: ReadDb, eventId: number) {
  return db
    .select({ tierId: registrations.tierId, status: registrations.status })
    .from(registrations)
    .where(eq(registrations.eventId, eventId));
}

/** The user's status on each of these events they have registered for. */
export async function listEventStatusesOfUser(
  db: ReadDb,
  userId: string,
  eventIds: number[],
) {
  return db
    .select({ eventId: registrations.eventId, status: registrations.status })
    .from(registrations)
    .where(
      and(
        eq(registrations.userId, userId),
        inArray(registrations.eventId, eventIds),
      ),
    );
}

/** Every registration of the user's, with its event, series, tier and category. */
export async function listRegistrationsOfUserWithEvents(
  db: ReadDb,
  userId: string,
) {
  return db
    .select({
      registrationId: registrations.id,
      status: registrations.status,
      event: events,
      eventSeries,
      tierName: registrationTiers.name,
      categoryName: eventCategories.name,
      categorySlug: eventCategories.slug,
      categoryColor: eventCategories.color,
    })
    .from(registrations)
    .innerJoin(events, eq(registrations.eventId, events.id))
    .leftJoin(eventSeries, eq(events.seriesId, eventSeries.id))
    .innerJoin(
      registrationTiers,
      eq(registrations.tierId, registrationTiers.id),
    )
    .leftJoin(eventCategories, eq(eventCategories.id, eventCategoryIdSql))
    .where(eq(registrations.userId, userId));
}

/** The user's registrations that aren't cancelled, each with its event and series. */
export async function listActiveRegistrationsOfUserWithEvents(
  db: ReadDb,
  userId: string,
) {
  return db
    .select({
      registrationId: registrations.id,
      status: registrations.status,
      event: events,
      eventSeries,
    })
    .from(registrations)
    .innerJoin(events, eq(registrations.eventId, events.id))
    .leftJoin(eventSeries, eq(events.seriesId, eventSeries.id))
    .where(
      and(
        eq(registrations.userId, userId),
        ne(registrations.status, "cancelled"),
      ),
    );
}

/** The user's latest confirmed spots on approval-required tiers, for other events. */
export async function listApprovedPerformancesOfUser(
  db: ReadDb,
  userId: string,
  excludeEventId: number,
  limit: number,
) {
  return db
    .select({
      registrationId: registrations.id,
      eventId: registrations.eventId,
      startsAt: events.startsAt,
      endsAt: events.endsAt,
      timeZone: events.timeZone,
      seriesName: eventSeries.name,
      tierName: registrationTiers.name,
    })
    .from(registrations)
    .innerJoin(events, eq(registrations.eventId, events.id))
    .innerJoin(
      registrationTiers,
      eq(registrations.tierId, registrationTiers.id),
    )
    .leftJoin(eventSeries, eq(events.seriesId, eventSeries.id))
    .where(
      and(
        eq(registrations.userId, userId),
        eq(registrations.status, "confirmed"),
        eq(registrationTiers.requiresApproval, true),
        ne(registrations.eventId, excludeEventId),
      ),
    )
    .orderBy(sql`${events.startsAt} desc`, desc(registrations.id))
    .limit(limit);
}

// ── counts ────────────────────────────────────────────────────────────────────

/** How many of the user's registrations have each status and attendance. */
export async function countByStatusAndAttendanceOfUser(
  db: ReadDb,
  userId: string,
) {
  return db
    .select({
      status: registrations.status,
      attendance: registrations.attendance,
      count: count(),
    })
    .from(registrations)
    .where(eq(registrations.userId, userId))
    .groupBy(registrations.status, registrations.attendance);
}

export async function countConfirmedByEventAndTier(
  db: ReadDb,
  eventIds: number[],
  tierIds: number[],
) {
  return db
    .select({
      eventId: registrations.eventId,
      tierId: registrations.tierId,
      count: count(),
    })
    .from(registrations)
    .where(
      and(
        inArray(registrations.eventId, eventIds),
        inArray(registrations.tierId, tierIds),
        eq(registrations.status, "confirmed"),
      ),
    )
    .groupBy(registrations.eventId, registrations.tierId);
}

export async function countConfirmed(
  db: ReadDb,
  eventId: number,
  tierId: number,
) {
  return db.$count(registrations, confirmedForTier(eventId, tierId));
}

/** Confirmed spots plus checkout holds that haven't expired by `now`. */
export async function countConfirmedAndHeld(
  db: ReadDb,
  eventId: number,
  tierId: number,
  now: Date,
) {
  return db.$count(
    registrations,
    and(
      eq(registrations.eventId, eventId),
      eq(registrations.tierId, tierId),
      or(
        eq(registrations.status, "confirmed"),
        and(
          eq(registrations.status, "awaiting_payment"),
          gt(registrations.expiresAt, now),
        ),
      ),
    ),
  );
}

export async function countRegistrationsWithCoupon(
  db: ReadDb,
  couponId: number,
) {
  return db.$count(registrations, eq(registrations.couponId, couponId));
}

// ── writes ────────────────────────────────────────────────────────────────────

export async function insertRegistration(
  db: DbOrTx,
  values: RegistrationValues,
) {
  const [registration] = await db
    .insert(registrations)
    .values(values)
    .returning();
  return registration;
}

export async function updateRegistration(
  db: DbOrTx,
  id: number,
  values: Partial<RegistrationValues>,
) {
  const [registration] = await db
    .update(registrations)
    .set(values)
    .where(eq(registrations.id, id))
    .returning();
  return registration;
}

/**
 * Updates the registration only while it still has status `from`, so of two
 * racing callers only one gets the row back; the other gets `undefined`.
 */
export async function updateRegistrationInStatus(
  db: DbOrTx,
  id: number,
  from: RegistrationStatus,
  values: Partial<RegistrationValues>,
) {
  const [registration] = await db
    .update(registrations)
    .set(values)
    .where(and(eq(registrations.id, id), eq(registrations.status, from)))
    .returning();
  return registration;
}

export async function deleteRegistration(db: DbOrTx, id: number) {
  const [registration] = await db
    .delete(registrations)
    .where(eq(registrations.id, id))
    .returning();
  return registration;
}

export async function deleteRegistrationsOfRequest(
  db: DbOrTx,
  requestId: number,
) {
  await db.delete(registrations).where(eq(registrations.requestId, requestId));
}

/**
 * For a query on `events`: true where the user has a registration for the
 * event, not counting cancelled ones unless asked.
 */
export function userHasRegistrationCondition(
  db: ReadDb,
  userId: string,
  { includeCancelled }: { includeCancelled: boolean },
) {
  return exists(
    db
      .select({ one: sql`1` })
      .from(registrations)
      .where(
        and(
          eq(registrations.eventId, events.id),
          eq(registrations.userId, userId),
          includeCancelled ? undefined : ne(registrations.status, "cancelled"),
        ),
      ),
  );
}
