import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import * as repo from "~/lib/repositories/eventComments.server";
import { seedEventSetup } from "./eventSetupFixtures";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

describe("eventComments repository", () => {
  it("leaves hidden comments out of counts and threads only", async () => {
    const { eventId } = await seedEventSetup();
    const first = await repo.insertComment(db, {
      eventId,
      userId: "ann",
      body: "hello",
    });
    const second = await repo.insertComment(db, {
      eventId,
      userId: "bob",
      body: "spam",
      parentCommentId: first.id,
    });
    await repo.updateComment(db, second.id, { moderationStatus: "hidden" });

    expect(await repo.countVisibleComments(db, eventId)).toBe(1);
    expect(await repo.listThreadParticipantRows(db, eventId)).toMatchObject([
      { userId: "ann", author: { email: "ann@example.com" } },
    ]);
    expect(
      (await repo.listCommentsOfEvent(db, eventId)).map((c) => c.body),
    ).toEqual(["hello", "spam"]);
    expect((await repo.findCommentById(db, first.id))?.body).toBe("hello");
    expect(await repo.listCommentsForModeration(db, [second.id])).toMatchObject(
      [{ body: "spam", event: { title: "Gala" } }],
    );
  });
});
