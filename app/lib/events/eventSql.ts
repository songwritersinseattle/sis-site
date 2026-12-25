import { sql } from "drizzle-orm";
import { events, eventSeries, registrations } from "~/lib/db/schema";

/** SQL: the event's local calendar date ("YYYY-MM-DD") in its own time zone. */
export const eventLocalDateSql = sql<string>`to_char(${events.startsAt} at time zone ${events.timeZone}, 'YYYY-MM-DD')`;

// The expressions below read `eventSeries` too, so the query must join it.

/** SQL: an event's category, its own if standalone, else its series'. */
export const eventCategoryIdSql = sql`coalesce(${events.categoryId}, ${eventSeries.categoryId})`;

/** SQL: an event's own title, falling back to its series' name. */
export const eventTitleSql = sql<string>`coalesce(nullif(${events.title}, ''), ${eventSeries.name})`;

/** SQL: confirmed registrations across every tier of the event. */
export const eventAttendeeCountSql = sql<number>`(select count(*) from ${registrations} where ${registrations.eventId} = ${events.id} and ${registrations.status} = 'confirmed')`;
