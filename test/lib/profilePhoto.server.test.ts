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
  insertTestUser,
} from "~/test/db";
import { insertBlob } from "~/test/attachments";

import { profilePhotoAction } from "~/lib/profilePhoto.server";
import { getUserPhotoUrls } from "~/lib/userPhotos.server";

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

const form = (fields: Record<string, string>) => {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) formData.set(key, value);
  return formData;
};

const imageOf = async (id: string) =>
  (await getUserPhotoUrls([id])).get(id) ?? null;

describe("profilePhotoAction", () => {
  it("returns null for an action that isn't a photo action", async () => {
    expect(await profilePhotoAction("updateProfile", form({}), "u")).toBeNull();
  });

  it("setPhoto attaches the member's own upload", async () => {
    const userId = await insertTestUser();
    const blob = await insertBlob(userId);

    const result = await profilePhotoAction(
      "setPhoto",
      form({ blobId: String(blob.id) }),
      userId,
    );

    expect(result).toEqual({ ok: true });
    expect(await imageOf(userId)).toContain(blob.key);
  });

  it("setPhoto reports a blob that isn't theirs, and a missing id", async () => {
    const userId = await insertTestUser();
    const otherId = await insertTestUser();
    const blob = await insertBlob(otherId);

    expect(
      await profilePhotoAction(
        "setPhoto",
        form({ blobId: String(blob.id) }),
        userId,
      ),
    ).toEqual({ imageError: "That upload wasn't found" });
    expect(await profilePhotoAction("setPhoto", form({}), userId)).toEqual({
      imageError: "Pick an image",
    });
    expect(await imageOf(userId)).toBeNull();
  });

  it("removePhoto clears the photo", async () => {
    const userId = await insertTestUser();
    const blob = await insertBlob(userId);
    await profilePhotoAction(
      "setPhoto",
      form({ blobId: String(blob.id) }),
      userId,
    );

    expect(await profilePhotoAction("removePhoto", form({}), userId)).toEqual({
      ok: true,
    });
    expect(await imageOf(userId)).toBeNull();
  });
});
