import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { loader } from "~/routes/classifieds/index";
import { insertAttachment } from "~/test/attachments";
import { readDbContext } from "~/lib/db-context";
import { userContext } from "~/lib/auth-context";
import { CLASSIFIEDS_PER_PAGE } from "~/lib/classifieds.server";
import {
  classifiedAds,
  classifiedCategories,
  type ClassifiedStatus,
} from "~/lib/db/schema";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
  insertTestUser,
} from "~/test/db";

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

function makeArgs(viewerId: string | null, query = "") {
  const context = new Map();
  context.set(readDbContext, db);
  context.set(userContext, viewerId ? { id: viewerId } : null);
  return {
    request: new Request(`http://localhost/classifieds${query}`),
    params: {},
    context,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

async function insertCategory(name: string, sortOrder: number) {
  const [row] = await db
    .insert(classifiedCategories)
    .values({ name, sortOrder })
    .returning({ id: classifiedCategories.id });
  return row.id;
}

async function insertAd(
  posterId: string,
  categoryId: number,
  overrides: Partial<{
    title: string;
    description: string;
    status: ClassifiedStatus;
    createdAt: Date;
  }> = {},
) {
  const [row] = await db
    .insert(classifiedAds)
    .values({
      posterId,
      categoryId,
      title: "Guitar",
      description: "Wanted",
      ...overrides,
    })
    .returning({ id: classifiedAds.id });
  return row.id;
}

describe("classifieds index", () => {
  it("gives logged-out visitors category counts but no ads", async () => {
    const poster = await insertTestUser();
    const gear = await insertCategory("Gear", 0);
    await insertCategory("Lessons", 1);
    await insertAd(poster, gear);
    await insertAd(poster, gear, { status: "fulfilled" });

    const data = await loader(makeArgs(null, `?category=${gear}`));

    expect(data.isLoggedIn).toBe(false);
    expect(data.ads).toEqual([]);
    expect(data.selectedCategoryId).toBeNull();
    expect(data.categories.map((c) => [c.name, c.adCount])).toEqual([
      ["Gear", 1],
      ["Lessons", 0],
    ]);
  });

  it("lists open ads newest first, hiding fulfilled and expired ones", async () => {
    const poster = await insertTestUser();
    const gear = await insertCategory("Gear", 0);
    await insertAd(poster, gear, {
      title: "Old",
      createdAt: new Date("2026-01-01T12:00:00Z"),
    });
    await insertAd(poster, gear, {
      title: "New",
      createdAt: new Date("2026-02-01T12:00:00Z"),
    });
    await insertAd(poster, gear, { title: "Done", status: "fulfilled" });
    await insertAd(poster, gear, { title: "Stale", status: "expired" });

    const viewer = await insertTestUser();
    const data = await loader(makeArgs(viewer));

    expect(data.ads.map((a) => a.title)).toEqual(["New", "Old"]);
    expect(data.categories[0].adCount).toBe(2);
  });

  it("narrows to a category and ignores an unknown one", async () => {
    const poster = await insertTestUser();
    const gear = await insertCategory("Gear", 0);
    const lessons = await insertCategory("Lessons", 1);
    await insertAd(poster, gear, { title: "Bass" });
    await insertAd(poster, lessons, { title: "Teacher" });

    const filtered = await loader(makeArgs(poster, `?category=${lessons}`));
    expect(filtered.selectedCategoryId).toBe(lessons);
    expect(filtered.ads.map((a) => a.title)).toEqual(["Teacher"]);

    for (const query of ["?category=9999", "?category=abc"]) {
      const unfiltered = await loader(makeArgs(poster, query));
      expect(unfiltered.selectedCategoryId).toBeNull();
      expect(unfiltered.ads).toHaveLength(2);
    }
  });

  it("shows a plain-text excerpt cut to 40 words, and the poster's details", async () => {
    const poster = await insertTestUser();
    const gear = await insertCategory("Gear", 0);
    const words = Array.from({ length: 60 }, (_, i) => `word${i}`).join(" ");
    await insertAd(poster, gear, {
      description: `**Looking** for a [bass](https://example.com).\n\n${words}`,
      createdAt: new Date("2026-03-05T20:00:00Z"),
    });

    const viewer = await insertTestUser();
    const [ad] = (await loader(makeArgs(viewer))).ads;

    expect(ad.excerpt.startsWith("Looking for a bass. word0")).toBe(true);
    expect(ad.excerpt).not.toMatch(/[*[\]]|https?:/);
    expect(ad.excerpt.endsWith("…")).toBe(true);
    expect(ad.excerpt.split(" ")).toHaveLength(40);
    expect(ad.categoryName).toBe("Gear");
    expect(ad.postedOn).toBe("Mar 5, 2026");
    expect(ad).not.toHaveProperty("description");
  });

  it("shows an ad's first photo as its thumbnail, and none for an ad without photos", async () => {
    const poster = await insertTestUser();
    const gear = await insertCategory("Gear", 0);
    const withPhotos = await insertAd(poster, gear, { title: "With photos" });
    await insertAd(poster, gear, { title: "Without" });
    const [, first] = await Promise.all(
      [1, 0].map((position) =>
        insertAttachment({
          recordType: "classified_ad",
          recordId: withPhotos,
          name: "photos",
          createdById: poster,
          position,
        }),
      ),
    );

    const { ads } = await loader(makeArgs(await insertTestUser()));

    const thumbnails = Object.fromEntries(
      ads.map((a) => [a.title, a.thumbnailUrl]),
    );
    expect(thumbnails["With photos"]).toContain(first.blob.key);
    expect(thumbnails.Without).toBeNull();
  });

  it("flags only the viewer's own ads", async () => {
    const me = await insertTestUser();
    const other = await insertTestUser();
    const gear = await insertCategory("Gear", 0);
    await insertAd(me, gear, { title: "Mine" });
    await insertAd(other, gear, { title: "Theirs" });

    const data = await loader(makeArgs(me));

    expect(Object.fromEntries(data.ads.map((a) => [a.title, a.isOwn]))).toEqual(
      { Mine: true, Theirs: false },
    );
    expect(data.ads[0]).not.toHaveProperty("posterId");
  });

  it("paginates and clamps an out-of-range page", async () => {
    const poster = await insertTestUser();
    const gear = await insertCategory("Gear", 0);
    for (let i = 0; i < CLASSIFIEDS_PER_PAGE + 1; i++) {
      await insertAd(poster, gear, {
        title: `Ad ${i}`,
        createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)),
      });
    }

    const first = await loader(makeArgs(poster));
    expect(first.totalPages).toBe(2);
    expect(first.ads).toHaveLength(CLASSIFIEDS_PER_PAGE);

    const second = await loader(makeArgs(poster, "?page=2"));
    expect(second.ads.map((a) => a.title)).toEqual(["Ad 0"]);

    const past = await loader(makeArgs(poster, "?page=99"));
    expect(past.currentPage).toBe(2);
    const junk = await loader(makeArgs(poster, "?page=abc"));
    expect(junk.currentPage).toBe(1);
  });
});
