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
import { action } from "~/routes/api/calendar-feed-token";
import { userContext } from "~/lib/auth-context";
import { calendarFeedTokens } from "~/lib/db/schema";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import { insertUser } from "../my-events/testFixtures";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

function post(_action: string, userId: string | null = "u1") {
  const context = new Map();
  context.set(userContext, userId ? { id: userId } : null);
  return action({
    request: new Request("http://localhost/api/calendar-feed-token", {
      method: "POST",
      body: new URLSearchParams({ _action }),
    }),
    params: {},
    context,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any);
}

const tokenOf = async (userId: string) =>
  (
    await db.query.calendarFeedTokens.findFirst({
      where: eq(calendarFeedTokens.userId, userId),
    })
  )?.token;

describe("calendar feed token action", () => {
  it("mints a token once, and replaces it on regenerate", async () => {
    await insertUser("u1");

    await post("generateCalendarFeedToken");
    const first = await tokenOf("u1");
    await post("generateCalendarFeedToken");
    expect(await tokenOf("u1")).toBe(first);

    await post("regenerateCalendarFeedToken");
    expect(await tokenOf("u1")).not.toBe(first);
  });

  it("refuses a signed-out visitor and an unknown action", async () => {
    await expect(post("generateCalendarFeedToken", null)).rejects.toMatchObject(
      { status: 401 },
    );
    await expect(post("nope")).rejects.toMatchObject({ status: 400 });
  });
});
