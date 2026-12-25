import { db } from "~/test/db";
import {
  eventCategories,
  events,
  eventSeries,
  registrationTiers,
  user,
} from "~/lib/db/schema";
import { eventTimes } from "~/test/events";

/** A category with two tiers, a series, two events in it, and two users. */
export async function seedEventSetup() {
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Showcase", slug: "showcase" })
    .returning();
  const [series] = await db
    .insert(eventSeries)
    .values({ name: "Monthly", categoryId: category.id })
    .returning();
  const times = eventTimes({
    date: "2099-06-13",
    startTime: "19:00:00",
    endTime: "21:00:00",
  });
  const [first, second] = await db
    .insert(events)
    .values(
      ["2099-06-13", "2099-07-13"].map((originalDate) => ({
        title: "Gala",
        seriesId: series.id,
        originalDate,
        ...times,
      })),
    )
    .returning();
  const [performer, attendee] = await db
    .insert(registrationTiers)
    .values([
      {
        categoryId: category.id,
        name: "Performer",
        slug: "performer",
        requiresApproval: true,
        isPublic: false,
        sortOrder: 0,
      },
      {
        categoryId: category.id,
        name: "Attendee",
        slug: "attendee",
        isPublic: true,
        showNamesOnCards: true,
        sortOrder: 1,
      },
    ])
    .returning();
  await db.insert(user).values(
    ["ann", "bob"].map((id) => ({
      id,
      name: id,
      email: `${id}@example.com`,
    })),
  );
  return {
    categoryId: category.id,
    seriesId: series.id,
    eventId: first.id,
    otherEventId: second.id,
    performer: performer.id,
    attendee: attendee.id,
  };
}
