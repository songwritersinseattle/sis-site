import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { eq } from "drizzle-orm";
import { readDbContext } from "~/lib/db-context";
import { loader } from "~/routes/events/upcoming";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import { eventCategories, events } from "~/lib/db/schema";
import { eventTimes } from "~/test/events";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

function makeArgs(url = "http://localhost/events") {
  const context = new Map();
  context.set(readDbContext, db);
  return {
    request: new Request(url),
    params: {},
    context,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

describe("events/upcoming loader — hidden events (#226)", () => {
  async function insertStandaloneEvent(title: string, isPublic: boolean) {
    const [category] = await db
      .insert(eventCategories)
      .values({ name: title, slug: title.toLowerCase().replace(/\s+/g, "-") })
      .returning({ id: eventCategories.id });

    // Comfortably in the future relative to the fixed "today" used
    // elsewhere in this repo's tests, and to the real clock.
    const date = "2099-01-01";
    await db.insert(events).values({
      categoryId: category.id,
      originalDate: date,
      ...eventTimes({ date, startTime: "19:00:00", endTime: "21:00:00" }),
      title,
      isPublic,
    });
  }

  it("excludes a hidden event from the public upcoming-events list", async () => {
    await insertStandaloneEvent("Hidden Event", false);

    const result = await loader(makeArgs());

    expect(
      result.upcomingRows.some((r) => r.event.title === "Hidden Event"),
    ).toBe(false);
  });

  it("includes a public event in the upcoming-events list", async () => {
    await insertStandaloneEvent("Public Event", true);

    const result = await loader(makeArgs());

    expect(
      result.upcomingRows.some((r) => r.event.title === "Public Event"),
    ).toBe(true);
  });
});

describe("events/upcoming loader — online join details (#387)", () => {
  it("never sends an event's join link to the browser", async () => {
    const [category] = await db
      .insert(eventCategories)
      .values({ name: "Support Group", slug: "support-group" })
      .returning({ id: eventCategories.id });
    await db.insert(events).values({
      categoryId: category.id,
      originalDate: "2099-01-01",
      ...eventTimes({
        date: "2099-01-01",
        startTime: "19:00:00",
        endTime: "21:00:00",
      }),
      title: "Support Group",
      isPublic: true,
      onlineUrl: "https://zoom.us/j/123",
      onlineInstructions: "Passcode: 4567",
    });

    const result = await loader(makeArgs());

    expect(result.upcomingRows).toHaveLength(1);
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("zoom.us");
    expect(serialized).not.toContain("4567");
  });
});

describe("events/upcoming loader — category filter", () => {
  async function insertEventIn(slug: string, title: string) {
    const category =
      (await db.query.eventCategories.findFirst({
        where: eq(eventCategories.slug, slug),
      })) ??
      (
        await db
          .insert(eventCategories)
          .values({ name: slug, slug })
          .returning()
      )[0];
    await db.insert(events).values({
      categoryId: category.id,
      originalDate: "2099-01-01",
      ...eventTimes({
        date: "2099-01-01",
        startTime: "19:00:00",
        endTime: "21:00:00",
      }),
      title,
      isPublic: true,
    });
  }

  it("narrows to ?category=, and ignores an unknown one", async () => {
    await insertEventIn("workshop", "A workshop");
    await insertEventIn("showcase", "A showcase");
    const titles = (result: Awaited<ReturnType<typeof loader>>) =>
      result.upcomingRows.map((r) => r.event.title);

    expect(
      titles(
        await loader(makeArgs("http://localhost/events?category=showcase")),
      ),
    ).toEqual(["A showcase"]);
    expect(
      titles(await loader(makeArgs("http://localhost/events?category=nope"))),
    ).toHaveLength(2);
  });
});
