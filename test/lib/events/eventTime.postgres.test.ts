import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { sql } from "drizzle-orm";
import { localToInstant } from "~/lib/events/eventTime";
import { setupDb, teardownDb, db } from "~/test/db";

beforeAll(setupDb);
afterAll(teardownDb);

// localToInstant must resolve every local time the way Postgres's
// AT TIME ZONE does, because migration 0010 backfilled events.starts_at with
// it and later writes come from the app. DST edges are the interesting part.
describe("localToInstant agrees with Postgres AT TIME ZONE", () => {
  const cases: [string, string, string][] = [
    ["2026-07-04", "19:00", "America/Los_Angeles"],
    ["2026-01-10", "19:00", "America/Los_Angeles"],
    ["2026-03-08", "01:59", "America/Los_Angeles"], // just before the gap
    ["2026-03-08", "02:00", "America/Los_Angeles"], // start of the gap
    ["2026-03-08", "02:30", "America/Los_Angeles"], // inside the gap
    ["2026-03-08", "03:00", "America/Los_Angeles"], // just after the gap
    ["2026-11-01", "00:59", "America/Los_Angeles"], // before the repeat
    ["2026-11-01", "01:00", "America/Los_Angeles"], // start of the repeat
    ["2026-11-01", "01:30", "America/Los_Angeles"], // inside the repeat
    ["2026-11-01", "02:00", "America/Los_Angeles"], // after the repeat
    ["2026-03-29", "01:30", "Europe/Berlin"], // a gap in another zone
    ["2026-10-25", "02:30", "Europe/Berlin"], // a repeat in another zone
    ["2026-07-04", "19:00", "Asia/Tokyo"],
  ];

  it.each(cases)("%s %s in %s", async (date, time, timeZone) => {
    const result = await db.execute<{ ms: string }>(
      sql`select (extract(epoch from (${date}::date + ${time}::time) at time zone ${timeZone}) * 1000)::bigint::text as ms`,
    );
    expect(String(localToInstant(date, time, timeZone).epochMilliseconds)).toBe(
      result.rows[0].ms,
    );
  });
});
