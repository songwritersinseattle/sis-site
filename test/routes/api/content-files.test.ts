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

import { action } from "~/routes/api/content-files";
import { userContext } from "~/lib/auth-context";
import { attachments, blobs } from "~/lib/db/schema";
import { insertBlob } from "~/test/attachments";
import { fileStore } from "~/test/storage";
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

function call(
  viewerId: string,
  role: string | null,
  body: Record<string, unknown>,
) {
  const viewer = { id: viewerId, roles: role ? [role] : [] };
  const context = new Map();
  context.set(userContext, viewer);
  return action({
    request: new Request("http://localhost/api/content-files", {
      method: "POST",
      body: JSON.stringify(body),
    }),
    context,
    params: {},
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any);
}

const pdf = {
  filename: "bylaws.pdf",
  contentType: "application/pdf",
  byteSize: 20 * 1024 * 1024,
};

describe("api/content-files", () => {
  it("starts an upload of any type, to be downloaded under its own name", async () => {
    const editor = await insertTestUser();
    const presign = vi.spyOn(fileStore, "presignUpload");

    const response = await call(editor, "superadmin", pdf);

    expect(response.status).toBe(200);
    expect(presign).toHaveBeenCalledWith(
      expect.objectContaining({
        contentType: "application/pdf",
        contentDisposition: expect.stringContaining('filename="bylaws.pdf"'),
      }),
    );
    presign.mockRestore();
  });

  it("attaches the upload to the CMS file library and returns its URL", async () => {
    const editor = await insertTestUser();
    const blob = await insertBlob(editor, pdf);

    const response = await call(editor, "superadmin", { blobId: blob.id });

    expect(response.status).toBe(200);
    expect((await response.json()).url).toContain(blob.key);
    expect(await db.select().from(attachments)).toMatchObject([
      { recordType: "cms_library", name: "files", blobId: blob.id },
    ]);
  });

  it("is refused to a member who can't edit pages or posts", async () => {
    const member = await insertTestUser();

    await expect(call(member, null, pdf)).rejects.toMatchObject({
      status: 403,
    });
    expect(await db.select().from(blobs)).toEqual([]);
  });

  it("refuses a file over the limit, and a blob id that isn't one", async () => {
    const editor = await insertTestUser();
    const tooBig = { ...pdf, byteSize: 101 * 1024 * 1024 };

    expect((await call(editor, "superadmin", tooBig)).status).toBe(400);
    expect((await call(editor, "superadmin", { blobId: "nope" })).status).toBe(
      400,
    );
  });
});
