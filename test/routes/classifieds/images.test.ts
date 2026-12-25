import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";

import { action, loader } from "~/routes/classifieds/edit";
import { readDbContext } from "~/lib/db-context";
import { userContext } from "~/lib/auth-context";
import {
  attachments,
  blobs,
  classifiedAds,
  classifiedCategories,
} from "~/lib/db/schema";
import { ATTACHMENT_DEFINITIONS } from "~/lib/attachments";
import { fileStore } from "~/test/storage";
import { restrictUser } from "~/lib/userRestrictions.server";
import { insertAttachment, insertBlob } from "~/test/attachments";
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

const MAX = ATTACHMENT_DEFINITIONS.classified_ad.photos.max;

const ADMIN = ["superadmin"];
let counter = 0;

function makeArgs(
  viewerId: string,
  adId: number,
  fields?: [string, string][],
  roles?: string[],
) {
  const context = new Map();
  context.set(readDbContext, db);
  context.set(userContext, { id: viewerId, roles });
  return {
    request: new Request("http://localhost/classifieds/1/edit", {
      method: fields ? "POST" : "GET",
      body: fields ? new URLSearchParams(fields) : undefined,
    }),
    params: { adId: String(adId) },
    context,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

async function insertAd(posterId: string) {
  counter += 1;
  const [category] = await db
    .insert(classifiedCategories)
    .values({ name: `Gear ${counter}` })
    .returning({ id: classifiedCategories.id });
  const [ad] = await db
    .insert(classifiedAds)
    .values({
      posterId,
      categoryId: category.id,
      title: "Wanted: bass",
      description: "x",
    })
    .returning({ id: classifiedAds.id });
  return ad.id;
}

const photo = (adId: number, createdById: string, position = 0) =>
  insertAttachment({
    recordType: "classified_ad",
    recordId: adId,
    name: "photos",
    createdById,
    position,
  });

const add = (blobId: number): [string, string][] => [
  ["_action", "addImage"],
  ["blobId", String(blobId)],
];

describe("classifieds edit: photos", () => {
  it("loads an ad's photos in order", async () => {
    const poster = await insertTestUser();
    const adId = await insertAd(poster);
    const second = await photo(adId, poster, 1);
    const first = await photo(adId, poster, 0);

    const data = await loader(makeArgs(poster, adId));

    expect(data.images.map((i) => i.id)).toEqual([first.id, second.id]);
  });

  it("attaches an uploaded photo for the poster", async () => {
    const poster = await insertTestUser();
    const adId = await insertAd(poster);
    const blob = await insertBlob(poster);

    expect(await action(makeArgs(poster, adId, add(blob.id)))).toEqual({
      ok: true,
    });
    expect((await db.select().from(attachments))[0]).toMatchObject({
      recordType: "classified_ad",
      recordId: String(adId),
      name: "photos",
      blobId: blob.id,
      position: 0,
    });
  });

  it("reports a refused photo instead of throwing", async () => {
    const poster = await insertTestUser();
    const adId = await insertAd(poster);

    // Someone else's upload.
    const theirs = await insertBlob(await insertTestUser());
    expect(await action(makeArgs(poster, adId, add(theirs.id)))).toEqual({
      imageError: "That upload wasn't found",
    });

    // A full ad.
    for (let i = 0; i < MAX; i++) await photo(adId, poster, i);
    const extra = await insertBlob(poster);
    expect(await action(makeArgs(poster, adId, add(extra.id)))).toEqual({
      imageError: `There can be at most ${MAX} photos`,
    });
  });

  it("400s a missing or non-numeric upload id", async () => {
    const poster = await insertTestUser();
    const adId = await insertAd(poster);
    for (const blobId of ["abc", ""]) {
      await expect(
        action(
          makeArgs(poster, adId, [
            ["_action", "addImage"],
            ["blobId", blobId],
          ]),
        ),
      ).rejects.toMatchObject({ status: 400 });
    }
  });

  it("removes a photo, its blob and its stored file", async () => {
    const poster = await insertTestUser();
    const adId = await insertAd(poster);
    const existing = await photo(adId, poster);

    expect(
      await action(
        makeArgs(poster, adId, [
          ["_action", "removeImage"],
          ["imageId", String(existing.id)],
        ]),
      ),
    ).toEqual({ ok: true });
    expect(await db.select().from(attachments)).toHaveLength(0);
    expect(await db.select().from(blobs)).toHaveLength(0);
    expect(fileStore.objects.has(existing.blob.key)).toBe(false);
  });

  it("404s removing a photo that isn't this ad's", async () => {
    const poster = await insertTestUser();
    const adId = await insertAd(poster);
    const other = await photo(await insertAd(poster), poster);

    for (const imageId of [String(other.id), "9999", "abc"]) {
      await expect(
        action(
          makeArgs(poster, adId, [
            ["_action", "removeImage"],
            ["imageId", imageId],
          ]),
        ),
      ).rejects.toMatchObject({ status: 404 });
    }
    expect(await db.select().from(attachments)).toHaveLength(1);
  });

  it("reorders photos, and reports a stale list", async () => {
    const poster = await insertTestUser();
    const adId = await insertAd(poster);
    const [a, b, c] = await Promise.all(
      [0, 1, 2].map((position) => photo(adId, poster, position)),
    );
    const order = (ids: number[]): [string, string][] => [
      ["_action", "reorderImages"],
      ...ids.map((id): [string, string] => ["id", String(id)]),
    ];

    expect(
      await action(makeArgs(poster, adId, order([c.id, a.id, b.id]))),
    ).toEqual({ ok: true });
    expect(
      (await loader(makeArgs(poster, adId))).images.map((i) => i.id),
    ).toEqual([c.id, a.id, b.id]);

    expect(await action(makeArgs(poster, adId, order([a.id, b.id])))).toEqual({
      imageError: expect.stringContaining("changed"),
    });
    await expect(
      action(makeArgs(poster, adId, order([a.id, b.id, NaN]))),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe("classifieds edit: who can change photos", () => {
  it("lets an admin add and remove photos on someone else's ad", async () => {
    const poster = await insertTestUser();
    const admin = await insertTestUser();
    const adId = await insertAd(poster);
    const existing = await photo(adId, poster);
    const adminsUpload = await insertBlob(admin);

    expect(
      await action(makeArgs(admin, adId, add(adminsUpload.id), ADMIN)),
    ).toEqual({ ok: true });
    expect(
      await action(
        makeArgs(
          admin,
          adId,
          [
            ["_action", "removeImage"],
            ["imageId", String(existing.id)],
          ],
          ADMIN,
        ),
      ),
    ).toEqual({ ok: true });
  });

  it("404s a member who isn't the poster or an admin", async () => {
    const poster = await insertTestUser();
    const other = await insertTestUser();
    const adId = await insertAd(poster);
    const existing = await photo(adId, poster);
    const otherUpload = await insertBlob(other);

    await expect(
      action(makeArgs(other, adId, add(otherUpload.id))),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      action(
        makeArgs(other, adId, [
          ["_action", "removeImage"],
          ["imageId", String(existing.id)],
        ]),
      ),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      action(makeArgs(other, adId, [["_action", "reorderImages"]])),
    ).rejects.toMatchObject({ status: 404 });
    expect(await db.select().from(attachments)).toHaveLength(1);
  });

  it("stops a poster whose posting is suspended", async () => {
    const poster = await insertTestUser();
    const adId = await insertAd(poster);
    const existing = await photo(adId, poster);
    const upload = await insertBlob(poster);
    await restrictUser(poster, "classifieds", null);

    for (const fields of [
      add(upload.id),
      [
        ["_action", "removeImage"],
        ["imageId", String(existing.id)],
      ] as [string, string][],
      [["_action", "reorderImages"]] as [string, string][],
    ]) {
      await expect(
        action(makeArgs(poster, adId, fields)),
      ).rejects.toMatchObject({ status: 403 });
    }
    expect(await db.select().from(attachments)).toHaveLength(1);
  });
});
