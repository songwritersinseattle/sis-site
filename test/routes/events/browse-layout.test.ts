import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { loader } from "~/routes/events/browse-layout";
import { userContext } from "~/lib/auth-context";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import { eventCategories, events } from "~/lib/db/schema";
import { eventTimes } from "~/test/events";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

function makeArgs(userId: string | null) {
  const context = new Map();
  context.set(userContext, userId ? { id: userId } : null);
  return {
    request: new Request("http://localhost/events"),
    params: {},
    context,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

describe("events/browse-layout loader", () => {
  it("is not logged in for a signed-out visitor, and is for a signed-in member", async () => {
    expect((await loader(makeArgs(null))).isLoggedIn).toBe(false);
    expect((await loader(makeArgs("u1"))).isLoggedIn).toBe(true);
  });

  it("offers the categories that have a public event, past or upcoming", async () => {
    const [past, upcoming, empty, hidden] = await db
      .insert(eventCategories)
      .values([
        { name: "Workshop", slug: "workshop" },
        { name: "Showcase", slug: "showcase" },
        { name: "Never Held", slug: "never-held" },
        { name: "Hidden", slug: "hidden" },
      ])
      .returning({ id: eventCategories.id });
    const base = { startTime: "19:00:00", endTime: "21:00:00" };
    await db.insert(events).values([
      {
        ...base,
        categoryId: past.id,
        originalDate: "2020-01-01",
        ...eventTimes({ date: "2020-01-01" }),
        isPublic: true,
      },
      {
        ...base,
        categoryId: upcoming.id,
        originalDate: "2099-01-01",
        ...eventTimes({ date: "2099-01-01" }),
        isPublic: true,
      },
      {
        ...base,
        categoryId: hidden.id,
        originalDate: "2099-01-01",
        ...eventTimes({ date: "2099-01-01" }),
        isPublic: false,
      },
    ]);
    expect(empty.id).toBeDefined();

    const { categories } = await loader(makeArgs(null));

    expect(categories).toEqual([
      { slug: "showcase", name: "Showcase" },
      { slug: "workshop", name: "Workshop" },
    ]);
  });
});
