import { and, asc, count, eq, inArray, sql, exists } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import {
  eventCategories,
  events,
  eventSeries,
  registrationRequests,
  registrationTiers,
} from "~/lib/db/schema";

type RequestValues = typeof registrationRequests.$inferInsert;

// id tiebreaker: createdAt alone can tie under Postgres.
const oldestFirst = [
  asc(registrationRequests.createdAt),
  asc(registrationRequests.id),
];

export async function findRequestById(db: ReadDb, id: number) {
  return db.query.registrationRequests.findFirst({
    where: eq(registrationRequests.id, id),
  });
}

export async function findPendingRequest(
  db: ReadDb,
  eventId: number,
  tierId: number,
  userId: string,
) {
  return db.query.registrationRequests.findFirst({
    where: and(
      eq(registrationRequests.eventId, eventId),
      eq(registrationRequests.tierId, tierId),
      eq(registrationRequests.userId, userId),
      eq(registrationRequests.status, "pending"),
    ),
  });
}

/** Requests of any status for these events and tiers, oldest first. */
export async function listRequestsForEvents(
  db: ReadDb,
  eventIds: number[],
  tierIds: number[],
) {
  return db
    .select()
    .from(registrationRequests)
    .where(
      and(
        inArray(registrationRequests.eventId, eventIds),
        inArray(registrationRequests.tierId, tierIds),
      ),
    )
    .orderBy(...oldestFirst);
}

/** Every request, oldest first, with its event's schedule and its tier's name. */
export async function listRequestsWithEventAndTier(db: ReadDb) {
  return db
    .select({
      request: registrationRequests,
      startsAt: events.startsAt,
      endsAt: events.endsAt,
      timeZone: events.timeZone,
      seriesId: events.seriesId,
      tierName: registrationTiers.name,
    })
    .from(registrationRequests)
    .innerJoin(events, eq(registrationRequests.eventId, events.id))
    .innerJoin(
      registrationTiers,
      eq(registrationRequests.tierId, registrationTiers.id),
    )
    .orderBy(...oldestFirst);
}

/** A user's pending requests, each with its event, series, tier and category. */
export async function listPendingRequestsOfUserWithEvents(
  db: ReadDb,
  userId: string,
) {
  return db
    .select({
      requestId: registrationRequests.id,
      event: events,
      eventSeries,
      tierName: registrationTiers.name,
      categoryName: eventCategories.name,
      categorySlug: eventCategories.slug,
      categoryColor: eventCategories.color,
    })
    .from(registrationRequests)
    .innerJoin(events, eq(registrationRequests.eventId, events.id))
    .leftJoin(eventSeries, eq(events.seriesId, eventSeries.id))
    .innerJoin(
      registrationTiers,
      eq(registrationRequests.tierId, registrationTiers.id),
    )
    .leftJoin(
      eventCategories,
      eq(
        eventCategories.id,
        sql`coalesce(${events.categoryId}, ${eventSeries.categoryId})`,
      ),
    )
    .where(
      and(
        eq(registrationRequests.userId, userId),
        eq(registrationRequests.status, "pending"),
      ),
    );
}

/** Which of these events the user has a pending request for. */
export async function listPendingRequestEventIdsOfUser(
  db: ReadDb,
  userId: string,
  eventIds: number[],
) {
  return db
    .select({ eventId: registrationRequests.eventId })
    .from(registrationRequests)
    .where(
      and(
        eq(registrationRequests.userId, userId),
        eq(registrationRequests.status, "pending"),
        inArray(registrationRequests.eventId, eventIds),
      ),
    );
}

const pendingFor = (eventIds: number[], tierIds: number[]) =>
  and(
    inArray(registrationRequests.eventId, eventIds),
    inArray(registrationRequests.tierId, tierIds),
    eq(registrationRequests.status, "pending"),
  );

export async function countPendingByEvent(
  db: ReadDb,
  eventIds: number[],
  tierIds: number[],
) {
  return db
    .select({ eventId: registrationRequests.eventId, count: count() })
    .from(registrationRequests)
    .where(pendingFor(eventIds, tierIds))
    .groupBy(registrationRequests.eventId);
}

export async function countPendingByEventAndTier(
  db: ReadDb,
  eventIds: number[],
  tierIds: number[],
) {
  return db
    .select({
      eventId: registrationRequests.eventId,
      tierId: registrationRequests.tierId,
      count: count(),
    })
    .from(registrationRequests)
    .where(pendingFor(eventIds, tierIds))
    .groupBy(registrationRequests.eventId, registrationRequests.tierId);
}

export async function countPendingWithCoupon(db: ReadDb, couponId: number) {
  return db.$count(
    registrationRequests,
    and(
      eq(registrationRequests.couponId, couponId),
      eq(registrationRequests.status, "pending"),
    ),
  );
}

export async function insertRequest(db: DbOrTx, values: RequestValues) {
  const [request] = await db
    .insert(registrationRequests)
    .values(values)
    .returning();
  return request;
}

export async function updateRequest(
  db: DbOrTx,
  id: number,
  values: Partial<RequestValues>,
) {
  await db
    .update(registrationRequests)
    .set(values)
    .where(eq(registrationRequests.id, id));
}

/** Like `updateRequest`, but does nothing once the request is no longer pending. */
export async function updatePendingRequest(
  db: DbOrTx,
  id: number,
  values: Partial<RequestValues>,
) {
  await db
    .update(registrationRequests)
    .set(values)
    .where(
      and(
        eq(registrationRequests.id, id),
        eq(registrationRequests.status, "pending"),
      ),
    );
}

/** For a query on `events`: true where the user has a pending request. */
export function userHasPendingRequestCondition(db: ReadDb, userId: string) {
  return exists(
    db
      .select({ one: sql`1` })
      .from(registrationRequests)
      .where(
        and(
          eq(registrationRequests.eventId, events.id),
          eq(registrationRequests.userId, userId),
          eq(registrationRequests.status, "pending"),
        ),
      ),
  );
}
