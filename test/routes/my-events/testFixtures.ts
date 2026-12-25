import { eq } from "drizzle-orm";
import { db } from "~/test/db";
import {
  eventCategories,
  events,
  registrations,
  registrationTiers,
  user,
} from "~/lib/db/schema";
import { userContext } from "~/lib/auth-context";
import { eventTimes } from "~/test/events";

export function makeLoaderArgs(
  userId = "u1",
  url = "http://localhost/my-events",
) {
  const context = new Map();
  context.set(userContext, {
    id: userId,
    name: "Test User",
    email: `${userId}@example.com`,
  });
  return {
    request: new Request(url),
    params: {},
    context,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

export async function insertUser(id: string) {
  await db
    .insert(user)
    .values({ id, name: id, email: `${id}@example.com` })
    .onConflictDoNothing();
}

/** A fresh category + attendee tier, and a member registered for events in it by date. */
export async function insertRegistrations(
  userId: string,
  dates: {
    date: string;
    status?: "confirmed" | "cancelled";
    /** A category slug; each gets its own category (and tier), created on first use. */
    category?: string;
  }[],
) {
  await insertUser(userId);
  const eventIds: number[] = [];
  for (const { date, status, category: categorySlug = "open-mic" } of dates) {
    const category =
      (await db.query.eventCategories.findFirst({
        where: eq(eventCategories.slug, categorySlug),
      })) ??
      (
        await db
          .insert(eventCategories)
          .values({ name: categorySlug, slug: categorySlug, color: "#c43d00" })
          .returning()
      )[0];
    const tier =
      (await db.query.registrationTiers.findFirst({
        where: eq(registrationTiers.categoryId, category.id),
      })) ??
      (
        await db
          .insert(registrationTiers)
          .values({
            categoryId: category.id,
            name: "Attendee",
            slug: "attendee",
          })
          .returning()
      )[0];
    const [event] = await db
      .insert(events)
      .values({
        categoryId: category.id,
        originalDate: date,
        ...eventTimes({ date, startTime: "19:00:00", endTime: "21:00:00" }),
        title: `Event on ${date}`,
      })
      .returning({ id: events.id });
    await db.insert(registrations).values({
      eventId: event.id,
      tierId: tier.id,
      userId,
      status: status ?? "confirmed",
    });
    eventIds.push(event.id);
  }
  return eventIds;
}
