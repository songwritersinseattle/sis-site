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
  db,
  insertCredentialAccount,
} from "~/test/db";
import { insertAttachment, insertBlob } from "~/test/attachments";
import { getUserPhotoUrls, withUserPhotos } from "~/lib/userPhotos.server";
import { getAttachmentUrls } from "~/lib/attachments.server";

import {
  attachments,
  blobVariants,
  blobs,
  classifiedAds,
  classifiedCategories,
  passkey,
  user,
  userRoles,
} from "~/lib/db/schema";
import { eq } from "drizzle-orm";
import {
  deleteUser,
  getPublicProfile,
  getUserProfilesByIds,
  searchUsers,
  setUserRoles,
} from "~/lib/users.server";
import { fileStore, storeFile } from "~/test/storage";
import { defineAbilitiesFor } from "~/lib/abilities";

// What the route hands in for a viewer: nothing for a signed-out visitor.
const abilityFor = (viewer: { id?: string; roles?: string[] } | null) =>
  defineAbilitiesFor(viewer);

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

async function insertUser(
  id: string,
  name: string,
  email: string,
  profile?: {
    image?: string;
    bio?: string;
    profileVisibility?: "public" | "members" | "invisible";
    banned?: boolean;
  },
) {
  await db.insert(user).values({ id, name, email, ...profile });
  await insertCredentialAccount(id);
}

const admin = { id: "admin1", roles: ["superadmin"] };

describe("searchUsers", () => {
  it("matches on a substring of the name, case-insensitively", async () => {
    await insertUser("u1", "Chris Example", "chris@example.com");
    await insertUser("u2", "Nat Budin", "nat@example.com");

    const results = await searchUsers("chris");
    expect(results.map((r) => r.id)).toEqual(["u1"]);

    const resultsUpper = await searchUsers("CHRIS");
    expect(resultsUpper.map((r) => r.id)).toEqual(["u1"]);
  });

  it("matches on a substring of the email", async () => {
    await insertUser("u1", "Chris Example", "chris@example.com");
    await insertUser("u2", "Nat Budin", "nat@example.com");

    const results = await searchUsers("nat@example");
    expect(results.map((r) => r.id)).toEqual(["u2"]);
  });

  it("returns an empty list for a query under 2 characters", async () => {
    await insertUser("u1", "Chris Example", "chris@example.com");

    expect(await searchUsers("")).toEqual([]);
    expect(await searchUsers("c")).toEqual([]);
    expect(await searchUsers("  ")).toEqual([]);
  });

  it("returns an empty list when nothing matches", async () => {
    await insertUser("u1", "Chris Example", "chris@example.com");

    expect(await searchUsers("zzz")).toEqual([]);
  });

  it("orders results by name", async () => {
    await insertUser("u1", "Zeb Example", "zeb@example.com");
    await insertUser("u2", "Amy Example", "amy@example.com");

    const results = await searchUsers("example");
    expect(results.map((r) => r.name)).toEqual(["Amy Example", "Zeb Example"]);
  });

  it("caps results at 10", async () => {
    for (let i = 0; i < 15; i++) {
      await insertUser(`u${i}`, `Match ${i}`, `match${i}@example.com`);
    }

    const results = await searchUsers("match");
    expect(results).toHaveLength(10);
  });

  it("returns id/name/email/image", async () => {
    await insertUser("u1", "Chris Example", "chris@example.com");

    const [result] = await searchUsers("chris");
    expect(result).toEqual({
      id: "u1",
      name: "Chris Example",
      email: "chris@example.com",
      image: null,
    });
  });
});

describe("getUserProfilesByIds", () => {
  it("returns image/bio keyed by user id", async () => {
    await insertUser("u1", "Chris Example", "chris@example.com", {
      bio: "Chris's bio",
    });
    await insertUser("u2", "Nat Budin", "nat@example.com");
    const photo = await insertAttachment({
      recordType: "user",
      recordId: "u1",
      name: "photo",
      createdById: "u1",
    });

    const profiles = await getUserProfilesByIds(["u1", "u2"]);
    expect(profiles.get("u1")).toEqual({
      image: fileStore.url(photo.blob.key),
      bio: "Chris's bio",
    });
    expect(profiles.get("u2")).toEqual({ image: null, bio: null });
  });

  it("returns an empty map for an empty id list without querying", async () => {
    const profiles = await getUserProfilesByIds([]);
    expect(profiles.size).toBe(0);
  });

  it("omits ids that don't exist", async () => {
    const profiles = await getUserProfilesByIds(["missing"]);
    expect(profiles.has("missing")).toBe(false);
  });
});

describe("getPublicProfile", () => {
  it("returns null for a nonexistent user", async () => {
    expect(
      await getPublicProfile("missing", null, abilityFor(null)),
    ).toBeNull();
  });

  describe("unclaimed placeholder accounts (#349)", () => {
    // A bare `user` row — no account, no passkey — like the placeholders
    // created for legacy guest registrations before anyone signs in.
    async function insertPlaceholder(id: string) {
      await db.insert(user).values({
        id,
        name: "Guest Performer",
        email: `${id}@example.com`,
        profileVisibility: "public",
      });
    }

    it("is hidden from anonymous viewers and other members even at public visibility", async () => {
      await insertPlaceholder("ghost");
      await insertUser("u1", "Viewer", "viewer@example.com");

      expect(
        await getPublicProfile("ghost", null, abilityFor(null)),
      ).toBeNull();
      expect(
        await getPublicProfile(
          "ghost",
          { id: "u1" },
          abilityFor({ id: "u1", roles: [] }),
        ),
      ).toBeNull();
    });

    it("is still visible to an admin and to the account itself", async () => {
      await insertPlaceholder("ghost");

      expect(
        await getPublicProfile("ghost", admin, abilityFor(admin)),
      ).toMatchObject({
        id: "ghost",
      });
      expect(
        await getPublicProfile(
          "ghost",
          { id: "ghost" },
          abilityFor({ id: "ghost", roles: [] }),
        ),
      ).toMatchObject({ id: "ghost" });
    });

    it("counts as claimed once it has a passkey, even with no account row", async () => {
      await insertPlaceholder("keyholder");
      await db.insert(passkey).values({
        id: "pk1",
        publicKey: "key",
        userId: "keyholder",
        credentialID: "cred1",
        counter: 0,
        deviceType: "singleDevice",
        backedUp: false,
      });

      expect(
        await getPublicProfile("keyholder", null, abilityFor(null)),
      ).toMatchObject({
        id: "keyholder",
      });
    });
  });

  it("public: visible to an anonymous viewer, a member, the owner, and an admin", async () => {
    await insertUser("u1", "Chris Example", "chris@example.com", {
      profileVisibility: "public",
    });

    const expected = {
      id: "u1",
      name: "Chris Example",
      image: null,
      bio: null,
    };
    expect(await getPublicProfile("u1", null, abilityFor(null))).toEqual(
      expected,
    );
    expect(
      await getPublicProfile("u1", { id: "u2" }, abilityFor({ id: "u2" })),
    ).toEqual(expected);
    expect(
      await getPublicProfile("u1", { id: "u1" }, abilityFor({ id: "u1" })),
    ).toEqual(expected);
    expect(await getPublicProfile("u1", admin, abilityFor(admin))).toEqual(
      expected,
    );
  });

  it("members (default): hidden from an anonymous viewer, visible to a signed-in member, the owner, and an admin", async () => {
    await insertUser("u1", "Chris Example", "chris@example.com");

    expect(await getPublicProfile("u1", null, abilityFor(null))).toBeNull();
    expect(
      await getPublicProfile("u1", { id: "u2" }, abilityFor({ id: "u2" })),
    ).not.toBeNull();
    expect(
      await getPublicProfile("u1", { id: "u1" }, abilityFor({ id: "u1" })),
    ).not.toBeNull();
    expect(
      await getPublicProfile("u1", admin, abilityFor(admin)),
    ).not.toBeNull();
  });

  it("invisible: hidden from everyone but the owner and an admin", async () => {
    await insertUser("u1", "Chris Example", "chris@example.com", {
      profileVisibility: "invisible",
    });

    expect(await getPublicProfile("u1", null, abilityFor(null))).toBeNull();
    expect(
      await getPublicProfile("u1", { id: "u2" }, abilityFor({ id: "u2" })),
    ).toBeNull();
    expect(
      await getPublicProfile("u1", { id: "u1" }, abilityFor({ id: "u1" })),
    ).not.toBeNull();
    expect(
      await getPublicProfile("u1", admin, abilityFor(admin)),
    ).not.toBeNull();
  });

  it("banned: hidden from everyone but the owner and an admin, even though its profileVisibility is public", async () => {
    await insertUser("u1", "Chris Example", "chris@example.com", {
      profileVisibility: "public",
      banned: true,
    });

    expect(await getPublicProfile("u1", null, abilityFor(null))).toBeNull();
    expect(
      await getPublicProfile("u1", { id: "u2" }, abilityFor({ id: "u2" })),
    ).toBeNull();
    // A banned account's sessions are deleted immediately (deactivateUsers),
    // so it can never actually be logged in to hit this in practice — but
    // this mirrors the same self-always-bypasses rule "invisible" already
    // gets above, rather than carving out a special case for a scenario
    // that can't occur.
    expect(
      await getPublicProfile("u1", { id: "u1" }, abilityFor({ id: "u1" })),
    ).not.toBeNull();
    expect(
      await getPublicProfile("u1", admin, abilityFor(admin)),
    ).not.toBeNull();
  });

  it("viaClassifiedAd: waives profileVisibility, but not a deactivated account", async () => {
    await insertUser("u1", "Chris Example", "chris@example.com", {
      profileVisibility: "invisible",
    });
    await insertUser("u2", "Banned Example", "banned@example.com", {
      profileVisibility: "invisible",
      banned: true,
    });
    const viaAd = { viaClassifiedAd: true };

    expect(
      await getPublicProfile("u1", { id: "u3" }, abilityFor({ id: "u3" })),
    ).toBeNull();
    expect(
      await getPublicProfile(
        "u1",
        { id: "u3" },
        abilityFor({ id: "u3" }),
        undefined,
        viaAd,
      ),
    ).toMatchObject({ id: "u1", name: "Chris Example" });
    expect(
      await getPublicProfile(
        "u2",
        { id: "u3" },
        abilityFor({ id: "u3" }),
        undefined,
        viaAd,
      ),
    ).toBeNull();
  });

  it("doesn't leak the profileVisibility or banned columns", async () => {
    await insertUser("u1", "Chris Example", "chris@example.com", {
      profileVisibility: "public",
    });

    const profile = await getPublicProfile("u1", null, abilityFor(null));
    expect(profile).not.toHaveProperty("profileVisibility");
    expect(profile).not.toHaveProperty("banned");
  });
});

describe("setUserRoles", () => {
  async function rolesOf(userId: string) {
    const rows = await db.query.userRoles.findMany({
      where: eq(userRoles.userId, userId),
    });
    return rows.map((r) => r.role).sort();
  }

  it("replaces the user's roles", async () => {
    await insertUser("u1", "Alice", "alice@example.com");
    await setUserRoles("u1", ["superadmin"]);

    await setUserRoles("u1", ["superadmin", "showcase_request_admin"]);

    expect(await rolesOf("u1")).toEqual([
      "showcase_request_admin",
      "superadmin",
    ]);
  });

  it("keeps the existing roles when the insert fails", async () => {
    await insertUser("u1", "Alice", "alice@example.com");
    await setUserRoles("u1", ["superadmin"]);

    // (userId, role) is unique, so a duplicate role fails the insert.
    await expect(
      setUserRoles("u1", ["showcase_request_admin", "showcase_request_admin"]),
    ).rejects.toThrow(/user_roles/);

    expect(await rolesOf("u1")).toEqual(["superadmin"]);
  });
});

async function insertAd(posterId: string) {
  const [category] = await db
    .insert(classifiedCategories)
    .values({ name: `Gear ${crypto.randomUUID()}` })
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

describe("profile photos", () => {
  it("are read from the photo attachment, not the user.image column", async () => {
    await insertUser("u1", "Alice", "alice@example.com", {
      image: "https://example.com/stale.jpg",
    });
    await insertUser("u2", "Bob", "bob@example.com");
    const photo = await insertAttachment({
      recordType: "user",
      recordId: "u2",
      name: "photo",
      createdById: "u2",
    });

    expect(
      Object.fromEntries(await getUserPhotoUrls(["u1", "u2", "u2"])),
    ).toEqual({ u2: fileStore.url(photo.blob.key) });
    expect(
      (await withUserPhotos([{ id: "u1" }, { id: "u2" }])).map((r) => r.image),
    ).toEqual([null, fileStore.url(photo.blob.key)]);
  });

  it("shows the size asked for once generated, else the original", async () => {
    await insertUser("u1", "Alice", "alice@example.com");
    const photo = await insertAttachment({
      recordType: "user",
      recordId: "u1",
      name: "photo",
      createdById: "u1",
    });
    await db.insert(blobVariants).values({
      blobId: photo.blob.id,
      name: "thumb",
      key: "variants/u1/thumb.webp",
      contentType: "image/webp",
      byteSize: 1,
      width: 128,
      height: 128,
    });

    const at = async (size?: "thumb" | "large") =>
      (await getUserPhotoUrls(["u1"], db, size)).get("u1");

    expect(await at()).toBe(fileStore.url("variants/u1/thumb.webp"));
    expect(await at("thumb")).toBe(fileStore.url("variants/u1/thumb.webp"));
    // Not generated yet.
    expect(await at("large")).toBe(fileStore.url(photo.blob.key));
  });

  it("getPublicProfile and searchUsers carry the photo", async () => {
    await insertUser("u1", "Alice Example", "alice@example.com", {
      profileVisibility: "public",
    });
    const photo = await insertAttachment({
      recordType: "user",
      recordId: "u1",
      name: "photo",
      createdById: "u1",
    });
    const url = fileStore.url(photo.blob.key);

    expect((await getPublicProfile("u1", null, abilityFor(null)))?.image).toBe(
      url,
    );
    expect((await searchUsers("Alice"))[0].image).toBe(url);
  });

  it("deleteUser purges the photo's file", async () => {
    await insertUser("u1", "Alice", "alice@example.com");
    const { blob } = await insertAttachment({
      recordType: "user",
      recordId: "u1",
      name: "photo",
      createdById: "u1",
    });

    await deleteUser("u1");

    expect(fileStore.objects.has(blob.key)).toBe(false);
    expect(await db.select().from(attachments)).toEqual([]);
  });

  it("deleteUser detaches and deletes the photos of the classified ads they posted", async () => {
    await insertUser("u1", "Alice", "alice@example.com");
    const ad = await insertAd("u1");
    const photo = await insertAttachment({
      recordType: "classified_ad",
      recordId: ad,
      name: "photos",
      createdById: "u1",
    });
    await db.insert(blobVariants).values({
      blobId: photo.blob.id,
      name: "thumb",
      key: "variants/ad/thumb.webp",
      contentType: "image/webp",
      byteSize: 1,
      width: 1,
      height: 1,
    });

    storeFile("variants/ad/thumb.webp", "image/webp", 1);

    await deleteUser("u1");

    // the photo and its variant are both gone from the bucket
    expect([...fileStore.objects.keys()]).toEqual([]);
    expect(await db.select().from(attachments)).toEqual([]);
    expect(await db.select().from(blobs)).toEqual([]);
  });

  it("deleteUser keeps a file they uploaded for someone else's record, and leaves an unattached one for the sweep", async () => {
    await insertUser("admin", "Admin", "admin@example.com");
    await insertUser("u2", "Bob", "bob@example.com");
    const banner = await insertAttachment({
      recordType: "event_series",
      recordId: 7,
      name: "banner",
      createdById: "admin",
    });
    const loose = await insertBlob("admin");

    await deleteUser("admin");

    // neither file left the bucket
    expect([...fileStore.objects.keys()].sort()).toEqual(
      [banner.blob.key, loose.key].sort(),
    );
    const rows = await db.select().from(blobs);
    expect(rows.map((b) => [b.id, b.createdById]).sort()).toEqual(
      [
        [banner.blob.id, null],
        [loose.id, null],
      ].sort(),
    );
    // Still attached, so still shown.
    expect(
      (await getAttachmentUrls("event_series", [7], "banner", db)).get("7"),
    ).toBe(fileStore.url(banner.blob.key));
  });
});
