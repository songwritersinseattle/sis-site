import { db } from "~/test/db";
import { eventCategories, eventSeries, events, user } from "~/lib/db/schema";
import { eventTimes } from "~/test/events";

/**
 * A series-backed event with its own fresh category+series — shared across
 * every /events/:eventId/manage/* tab's test file so each one doesn't
 * reimplement the same fixture. Each call creates its own category+series
 * (unique slug), so it's safe to call more than once per test.
 */
export async function insertEvent(
  overrides: Partial<typeof events.$inferInsert> = {},
) {
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Showcase", slug: `showcase-${crypto.randomUUID()}` })
    .returning({ id: eventCategories.id });
  const [series] = await db
    .insert(eventSeries)
    .values({
      name: "Test Series",
      categoryId: category.id,
      startTime: "19:00:00",
      endTime: "21:00:00",
    })
    .returning({ id: eventSeries.id });
  const [event] = await db
    .insert(events)
    .values({
      seriesId: series.id,
      originalDate: "2026-06-13",
      ...eventTimes({
        date: "2026-06-13",
        startTime: "19:00:00",
        endTime: "21:00:00",
      }),
      status: "scheduled",
      ...overrides,
    })
    .returning();
  return event;
}

export async function insertUser(
  id: string,
  email: string,
  name = "Test User",
) {
  await db.insert(user).values({ id, email, name });
}
