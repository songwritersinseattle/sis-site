import {
  and,
  asc,
  count,
  eq,
  inArray,
  isNull,
  min,
  ne,
  sql,
  type SQL,
} from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import { eventCategories, events, eventSeries } from "~/lib/db/schema";
import { notYetEnded } from "~/lib/events/eventClock";
import {
  eventAttendeeCountSql,
  eventCategoryIdSql,
  eventLocalDateSql,
  eventTitleSql,
} from "~/lib/events/eventSql";

/**
 * A filtered, sorted and possibly paged set of events. The caller builds the
 * conditions, which may refer to `events`, `eventSeries` and `eventCategories`.
 */
type EventPage = {
  where: SQL | undefined;
  orderBy: SQL[];
  limit?: number;
  offset?: number;
};

const categoryOfEvent = eq(eventCategories.id, eventCategoryIdSql);

export async function findEventById(db: ReadDb, id: number) {
  return db.query.events.findFirst({ where: eq(events.id, id) });
}

/** The series' event for this scheduled date, which a reschedule doesn't change. */
export async function findSeriesEvent(
  db: ReadDb,
  seriesId: number,
  originalDate: string,
) {
  return db.query.events.findFirst({
    where: and(
      eq(events.seriesId, seriesId),
      eq(events.originalDate, originalDate),
    ),
  });
}

export async function listEventsOfSeries(db: ReadDb, seriesId: number) {
  return db
    .select()
    .from(events)
    .where(eq(events.seriesId, seriesId))
    .orderBy(asc(events.originalDate));
}

export async function listSeriesEventsOnDates(
  db: ReadDb,
  seriesIds: number[],
  originalDates: string[],
) {
  return db.query.events.findMany({
    where: and(
      inArray(events.seriesId, seriesIds),
      inArray(events.originalDate, originalDates),
    ),
  });
}

/** The latest-starting events, past or future, each with its series. */
export async function listLatestEventsWithSeries(db: ReadDb, limit: number) {
  return db.query.events.findMany({
    with: { series: true },
    orderBy: sql`${events.startsAt} desc`,
    limit,
  });
}

/** For each series with an upcoming, public, uncancelled event, when the next one starts. */
export async function listNextEventStarts(db: ReadDb, seriesIds: number[]) {
  return db
    .select({
      seriesId: events.seriesId,
      nextStartsAt: min(events.startsAt),
    })
    .from(events)
    .where(
      and(
        inArray(events.seriesId, seriesIds),
        notYetEnded(),
        ne(events.status, "cancelled"),
        eq(events.isPublic, true),
      ),
    )
    .groupBy(events.seriesId);
}

export async function countEvents(db: ReadDb, where: SQL | undefined) {
  const [{ total }] = await db
    .select({ total: count() })
    .from(events)
    .leftJoin(eventSeries, eq(events.seriesId, eventSeries.id))
    .leftJoin(eventCategories, categoryOfEvent)
    .where(where);
  return total;
}

/** Events, each with its series and category, if it has them. */
export async function listEventsWithSeriesAndCategory(
  db: ReadDb,
  { where, orderBy, limit, offset }: EventPage,
) {
  let query = db
    .select({
      event: events,
      eventSeries,
      categoryId: eventCategories.id,
      categoryName: eventCategories.name,
      categoryColor: eventCategories.color,
    })
    .from(events)
    .leftJoin(eventSeries, eq(events.seriesId, eventSeries.id))
    .leftJoin(eventCategories, categoryOfEvent)
    .where(where)
    .orderBy(...orderBy)
    .$dynamic();
  if (limit !== undefined) query = query.limit(limit);
  if (offset !== undefined) query = query.offset(offset);
  return query;
}

/** One flat row per event, for a table: date, title, names and attendance. */
export async function listEventTableRows(
  db: ReadDb,
  { where, orderBy, limit, offset }: Required<EventPage>,
) {
  return db
    .select({
      id: events.id,
      date: eventLocalDateSql,
      title: eventTitleSql,
      seriesId: events.seriesId,
      seriesName: eventSeries.name,
      categoryName: eventCategories.name,
      isPublic: events.isPublic,
      status: events.status,
      attendeeCount: eventAttendeeCountSql,
    })
    .from(events)
    .leftJoin(eventSeries, eq(events.seriesId, eventSeries.id))
    .leftJoin(eventCategories, categoryOfEvent)
    .where(where)
    .orderBy(...orderBy)
    .limit(limit)
    .offset(offset);
}

/** The categories that have at least one matching event, by name. */
export async function listCategoriesOfEvents(
  db: ReadDb,
  where: SQL | undefined,
) {
  return db
    .selectDistinct({
      slug: eventCategories.slug,
      name: eventCategories.name,
    })
    .from(events)
    .leftJoin(eventSeries, eq(events.seriesId, eventSeries.id))
    .innerJoin(eventCategories, categoryOfEvent)
    .where(where)
    .orderBy(eventCategories.name);
}

export async function insertEvent(
  db: DbOrTx,
  values: typeof events.$inferInsert,
) {
  const [event] = await db.insert(events).values(values).returning();
  return event;
}

export async function updateEvent(
  db: DbOrTx,
  id: number,
  values: Partial<typeof events.$inferInsert>,
) {
  await db.update(events).set(values).where(eq(events.id, id));
}

/**
 * Stamps the event as announced, unless it already is. Returns whether this
 * call did the stamping, so only one of two racing callers gets `true`.
 */
export async function claimEventAnnouncement(db: DbOrTx, id: number, at: Date) {
  const [row] = await db
    .update(events)
    .set({ newEventAnnouncedAt: at })
    .where(and(eq(events.id, id), isNull(events.newEventAnnouncedAt)))
    .returning({ id: events.id });
  return row !== undefined;
}

export async function deleteEvent(db: DbOrTx, id: number) {
  await db.delete(events).where(eq(events.id, id));
}
