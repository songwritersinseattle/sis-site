import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
  insertTestUser,
} from "~/test/db";
import { insertAttachment } from "~/test/attachments";

import {
  attachments,
  blobVariants,
  eventCategories,
  eventSeries,
  events,
} from "~/lib/db/schema";
import { deleteEvent } from "~/lib/events/eventLifecycle.server";
import { deleteSeries } from "~/lib/events/seriesAdmin.server";
import {
  getBannerUrls,
  getSeriesBannerUrls,
} from "~/lib/events/banners.server";
import { fileStore } from "~/test/storage";
import { eventTimes } from "~/test/events";

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

async function insertSeries() {
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Open Mic", slug: `open-mic-${crypto.randomUUID()}` })
    .returning({ id: eventCategories.id });
  const [series] = await db
    .insert(eventSeries)
    .values({
      name: "Series",
      categoryId: category.id,
      startTime: "19:00:00",
      endTime: "21:00:00",
    })
    .returning();
  return series;
}

let dayCounter = 0;

async function insertEventIn(seriesId: number) {
  // A series has at most one event per date.
  dayCounter += 1;
  const date = `2026-07-${String(dayCounter).padStart(2, "0")}`;
  const [event] = await db
    .insert(events)
    .values({
      seriesId,
      originalDate: date,
      status: "scheduled",
      ...eventTimes({
        date,
        startTime: "19:00:00",
        endTime: "21:00:00",
      }),
    })
    .returning();
  return event;
}

const banner = (
  recordType: "event" | "event_series",
  recordId: number,
  createdById: string,
) => insertAttachment({ recordType, recordId, name: "banner", createdById });

describe("getBannerUrls", () => {
  it("gives an event its own banner, else its series', else nothing", async () => {
    const userId = await insertTestUser();
    const withBanner = await insertSeries();
    const without = await insertSeries();
    const own = await insertEventIn(withBanner.id);
    const inheriting = await insertEventIn(withBanner.id);
    const bare = await insertEventIn(without.id);
    const seriesBanner = await banner("event_series", withBanner.id, userId);
    const ownBanner = await banner("event", own.id, userId);

    const banners = await getBannerUrls([own, inheriting, bare], "original");

    expect(Object.fromEntries(banners)).toEqual({
      [own.id]: fileStore.url(ownBanner.blob.key),
      [inheriting.id]: fileStore.url(seriesBanner.blob.key),
    });
  });

  it("handles a standalone event with no series, and an empty list", async () => {
    const userId = await insertTestUser();
    const series = await insertSeries();
    const event = { id: (await insertEventIn(series.id)).id, seriesId: null };
    const own = await banner("event", event.id, userId);

    expect(
      Object.fromEntries(await getBannerUrls([event], "original")),
    ).toEqual({
      [event.id]: fileStore.url(own.blob.key),
    });
    expect(await getBannerUrls([], "original")).toEqual(new Map());
  });

  it("takes a fixed number of queries however many events there are", async () => {
    const series = await insertSeries();
    const rows = [
      await insertEventIn(series.id),
      await insertEventIn(series.id),
      await insertEventIn(series.id),
    ];
    // Count every time something starts a select on this handle.
    let selects = 0;
    const counting = new Proxy(db, {
      get(target, prop, receiver) {
        if (prop === "select") selects += 1;
        return Reflect.get(target, prop, receiver);
      },
    });

    await getBannerUrls(rows, "original", counting);

    expect(selects).toBe(2);

    selects = 0;
    await getBannerUrls(rows, "card", counting);
    // The same two, plus the variants of each.
    expect(selects).toBe(4);
  });
});

describe("banner sizes", () => {
  it("shows a variant once it's generated, else the original", async () => {
    const userId = await insertTestUser();
    const series = await insertSeries();
    const event = await insertEventIn(series.id);
    const own = await banner("event", event.id, userId);
    await db.insert(blobVariants).values({
      blobId: own.blob.id,
      name: "card",
      key: "variants/x/card.webp",
      contentType: "image/webp",
      byteSize: 1,
      width: 640,
      height: 360,
    });

    const at = async (size: "card" | "large" | "original") =>
      (await getBannerUrls([event], size)).get(event.id);

    expect(await at("card")).toBe(fileStore.url("variants/x/card.webp"));
    expect(await at("large")).toBe(fileStore.url(own.blob.key));
    expect(await at("original")).toBe(fileStore.url(own.blob.key));
  });
});

describe("getSeriesBannerUrls", () => {
  it("maps series ids to their banners", async () => {
    const userId = await insertTestUser();
    const series = await insertSeries();
    const other = await insertSeries();
    const seriesBanner = await banner("event_series", series.id, userId);

    expect(
      Object.fromEntries(
        await getSeriesBannerUrls([series.id, other.id], "original"),
      ),
    ).toEqual({ [series.id]: fileStore.url(seriesBanner.blob.key) });
  });
});

describe("deleting a record", () => {
  it("deleteEvent and deleteSeries purge their banners' files", async () => {
    const userId = await insertTestUser();
    const series = await insertSeries();
    const event = await insertEventIn(series.id);
    await banner("event", event.id, userId);
    const seriesBanner = await banner("event_series", series.id, userId);

    await deleteEvent(event.id);
    expect([...fileStore.objects.keys()]).toEqual([seriesBanner.blob.key]);

    await deleteSeries(series.id);
    expect([...fileStore.objects.keys()]).toEqual([]);
    expect(await db.select().from(attachments)).toEqual([]);
  });
});
