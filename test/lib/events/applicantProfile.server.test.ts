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
import { insertAttachment } from "~/test/attachments";
import { fileStore } from "~/test/storage";
import { user } from "~/lib/db/schema";
import { attachApplicantProfiles } from "~/lib/events/applicantProfile.server";
import type { RegistrationRequestDisplay } from "~/lib/events/display";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

function baseRequest(
  overrides: Partial<RegistrationRequestDisplay>,
): RegistrationRequestDisplay {
  return {
    id: 1,
    eventId: 999,
    tierId: 1,
    userId: null,
    status: "pending",
    name: "Someone",
    email: "someone@example.com",
    url: null,
    answers: [],
    rawAnswers: {},
    preferredDate: "2026-01-01",
    createdAt: new Date(),
    ...overrides,
  };
}

describe("attachApplicantProfiles", () => {
  it("resolves the linked account's image/bio when userId is set", async () => {
    await db.insert(user).values({
      id: "u1",
      name: "Chris Example",
      email: "chris@example.com",
      bio: "Chris's bio",
    });
    const photo = await insertAttachment({
      recordType: "user",
      recordId: "u1",
      name: "photo",
      createdById: "u1",
    });

    const [result] = await attachApplicantProfiles([
      baseRequest({ id: 1, userId: "u1" }),
    ]);
    expect(result.applicantProfile).toEqual({
      image: fileStore.url(photo.blob.key),
      bio: "Chris's bio",
    });
  });

  it("sets applicantProfile to null when the request has no linked account", async () => {
    const [result] = await attachApplicantProfiles([
      baseRequest({ id: 1, userId: null }),
    ]);
    expect(result.applicantProfile).toBeNull();
  });

  it("applies regardless of request status", async () => {
    const [result] = await attachApplicantProfiles([
      baseRequest({ id: 1, userId: null, status: "accepted" }),
    ]);
    expect(result.applicantProfile).toBeNull();
  });

  it("batches the lookup across multiple requests", async () => {
    await db.insert(user).values([
      { id: "u1", name: "Chris", email: "chris@example.com", bio: "Bio 1" },
      { id: "u2", name: "Nat", email: "nat@example.com", bio: "Bio 2" },
    ]);

    const results = await attachApplicantProfiles([
      baseRequest({ id: 1, userId: "u1" }),
      baseRequest({ id: 2, userId: "u2" }),
      baseRequest({ id: 3, userId: null }),
    ]);
    expect(results.map((r) => r.applicantProfile?.bio ?? null)).toEqual([
      "Bio 1",
      "Bio 2",
      null,
    ]);
  });
});
