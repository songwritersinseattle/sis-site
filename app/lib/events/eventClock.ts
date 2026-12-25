import { gt, lte } from "drizzle-orm";
import { events } from "~/lib/db/schema";

// "Has it happened yet" is a question about instants, not about the calendar
// date in some zone: a 7-9pm show is upcoming until 9pm wherever it is.

/** SQL: the event hasn't ended as of `now`. */
export function notYetEnded(now: Date = new Date()) {
  return gt(events.endsAt, now);
}

/** SQL: the event has ended as of `now`. */
export function alreadyEnded(now: Date = new Date()) {
  return lte(events.endsAt, now);
}

/** The event has ended as of `now`. */
export function hasEnded(
  event: { endsAt: Date },
  now: Date = new Date(),
): boolean {
  return event.endsAt <= now;
}

/** The event hasn't ended as of `now`. */
export function isUpcoming(
  event: { endsAt: Date },
  now: Date = new Date(),
): boolean {
  return event.endsAt > now;
}
