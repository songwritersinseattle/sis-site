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

// authMiddleware already ran at the root; this route only adds the
// signed-in check, which isn't what's under test.
vi.mock("~/lib/auth-middleware", () => ({
  requireAuthMiddleware: vi.fn<() => void>(),
}));

import { action } from "~/routes/api/direct-uploads";
import { userContext } from "~/lib/auth-context";
import { blobs } from "~/lib/db/schema";
import { MAX_UPLOAD_BYTES } from "~/lib/attachments";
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

function call(viewerId: string, body: Record<string, unknown>) {
  const context = new Map();
  context.set(userContext, { id: viewerId });
  return action({
    request: new Request("http://localhost/api/direct-uploads", {
      method: "POST",
      body: JSON.stringify(body),
    }),
    context,
    params: {},
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any);
}

describe("api/direct-uploads", () => {
  it("records a blob for the member and returns where to upload", async () => {
    const viewer = await insertTestUser();

    const response = await call(viewer, {
      filename: "bass.jpg",
      contentType: "image/jpeg",
      byteSize: 4321,
    });

    expect(response.status).toBe(200);
    const json = await response.json();
    expect(json).toEqual({
      blobId: expect.any(Number),
      uploadUrl: expect.stringMatching(
        /\/uploads\/[0-9a-f-]{36}\.jpg\?signed$/,
      ),
      headers: { "Content-Type": "image/jpeg" },
    });
    expect((await db.select().from(blobs))[0]).toMatchObject({
      id: json.blobId,
      filename: "bass.jpg",
      byteSize: 4321,
      createdById: viewer,
    });
  });

  it("refuses a type nothing accepts, and a size that's too big or not a number", async () => {
    const viewer = await insertTestUser();
    for (const body of [
      { filename: "a.pdf", contentType: "application/pdf", byteSize: 100 },
      {
        filename: "a.jpg",
        contentType: "image/jpeg",
        byteSize: MAX_UPLOAD_BYTES + 1,
      },
      { filename: "a.jpg", contentType: "image/jpeg", byteSize: "100" },
      { filename: "a.jpg", contentType: "image/jpeg" },
    ]) {
      const response = await call(viewer, body);
      expect(response.status).toBe(400);
      expect(await response.json()).toHaveProperty("error");
    }
    expect(await db.select().from(blobs)).toHaveLength(0);
  });

  it("refuses a request without a filename or type", async () => {
    const viewer = await insertTestUser();
    expect((await call(viewer, { byteSize: 100 })).status).toBe(400);
    expect(
      (await call(viewer, { filename: 5, contentType: "image/png" })).status,
    ).toBe(400);
  });
});
