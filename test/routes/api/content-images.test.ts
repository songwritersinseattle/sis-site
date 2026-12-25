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

import { action } from "~/routes/api/content-images";
import { userContext } from "~/lib/auth-context";
import { attachments } from "~/lib/db/schema";
import type { JobProducer } from "@ballast-js/jobs";
import { withJobProducer } from "@ballast-js/jobs/testing";
import { insertBlob } from "~/test/attachments";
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

function call(viewerId: string, role: string | null, blobId: unknown) {
  const viewer = { id: viewerId, roles: role ? [role] : [] };
  const context = new Map();
  context.set(userContext, viewer);
  return action({
    request: new Request("http://localhost/api/content-images", {
      method: "POST",
      body: JSON.stringify({ blobId }),
    }),
    context,
    params: {},
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any);
}

describe("api/content-images", () => {
  it("attaches the upload to the CMS library and returns its URL", async () => {
    const editor = await insertTestUser();
    const blob = await insertBlob(editor);

    const perform = vi.fn<JobProducer["perform"]>(async () => {});

    const response = await withJobProducer({ perform }, () =>
      call(editor, "superadmin", blob.id),
    );

    expect(response.status).toBe(200);
    expect((await response.json()).url).toContain(blob.key);
    expect(await db.select().from(attachments)).toMatchObject([
      { recordType: "cms_library", name: "images", blobId: blob.id },
    ]);
    // The job that strips the photo's EXIF.
    expect(perform).toHaveBeenCalledWith(
      expect.objectContaining({
        jobName: "generateBlobVariants",
        payload: { blobId: blob.id },
      }),
    );
  });

  it("is refused to a member who can't edit pages or posts", async () => {
    const member = await insertTestUser();
    const blob = await insertBlob(member);

    await expect(call(member, null, blob.id)).rejects.toMatchObject({
      status: 403,
    });
    expect(await db.select().from(attachments)).toEqual([]);
  });

  it("refuses someone else's upload, and a blob id that isn't one", async () => {
    const editor = await insertTestUser();
    const other = await insertTestUser();
    const blob = await insertBlob(other);

    expect((await call(editor, "superadmin", blob.id)).status).toBe(400);
    expect((await call(editor, "superadmin", "nope")).status).toBe(400);
  });
});
