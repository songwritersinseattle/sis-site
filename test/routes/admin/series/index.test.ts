import {
  vi,
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { readDbContext } from "~/lib/db-context";
import { eq } from "drizzle-orm";
import { action, loader } from "~/routes/admin/series/index";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
} from "~/test/db";
import { eventCategories, eventSeries } from "~/lib/db/schema";

vi.mock("react-router", () => ({
  createContext: () => ({}),
  redirect: (url: string) => ({ redirected: url }),
}));

// acceptPerformerRequestAndNotify/rejectPerformerRequestAndNotify
// (applicationNotifications.server.ts) pull in emails.server.ts's
// env-validated mail transport — mocked so this file doesn't need real
// env vars just to import the route module.
vi.mock("~/lib/events/emails.server", () => ({
  notifyEventReviewers: vi
    .fn<() => Promise<void>>()
    .mockResolvedValue(undefined),
  sendHostApplicationDecidedNotification: vi
    .fn<() => Promise<void>>()
    .mockResolvedValue(undefined),
}));

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeArgs(request?: Request): any {
  return { request, context: new Map([[readDbContext, db]]) };
}

function makeCreateSeriesRequest(fields: Record<string, string>): Request {
  const formData = new FormData();
  formData.set("_action", "createSeries");
  for (const [key, value] of Object.entries(fields)) {
    formData.set(key, value);
  }
  return new Request("http://localhost/admin/events/series", {
    method: "POST",
    body: formData,
  });
}

async function insertCategory(name: string, slug: string) {
  const [category] = await db
    .insert(eventCategories)
    .values({ name, slug })
    .returning({ id: eventCategories.id });
  return category;
}

describe("admin event series action — createSeries", () => {
  it("assigns the series to the submitted event category", async () => {
    await insertCategory("Showcase", "showcase");
    const workshop = await insertCategory("Workshop", "workshop");

    await action(
      makeArgs(
        makeCreateSeriesRequest({
          name: "New Series",
          categoryId: String(workshop.id),
          startTime: "19:00",
          endTime: "21:00",
        }),
      ),
    );

    const created = await db.query.eventSeries.findFirst({
      where: eq(eventSeries.name, "New Series"),
    });

    expect(created?.categoryId).toBe(workshop.id);
  });

  it("throws a 400 if no category was submitted", async () => {
    await insertCategory("Showcase", "showcase");

    await expect(
      action(
        makeArgs(
          makeCreateSeriesRequest({
            name: "New Series",
            startTime: "19:00",
            endTime: "21:00",
          }),
        ),
      ),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("throws a 400 if the submitted category doesn't exist", async () => {
    await expect(
      action(
        makeArgs(
          makeCreateSeriesRequest({
            name: "New Series",
            categoryId: "999999",
            startTime: "19:00",
            endTime: "21:00",
          }),
        ),
      ),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe("admin event series loader", () => {
  it("lists every series with its category name, plus the categories to pick from", async () => {
    const showcase = await insertCategory("Showcase", "showcase");
    const workshop = await insertCategory("Workshop", "workshop");
    await db.insert(eventSeries).values([
      {
        name: "Alpha Showcase",
        categoryId: showcase.id,
        startTime: "19:00",
        endTime: "21:00",
      },
      {
        name: "Beta Workshop",
        categoryId: workshop.id,
        startTime: "10:00",
        endTime: "12:00",
      },
    ]);

    const result = await loader(makeArgs());

    expect(
      result.seriesList.map((s) => [s.name, s.categoryName]),
    ).toStrictEqual([
      ["Alpha Showcase", "Showcase"],
      ["Beta Workshop", "Workshop"],
    ]);
    expect(result.categories.map((c) => c.name)).toStrictEqual([
      "Showcase",
      "Workshop",
    ]);
  });
});
