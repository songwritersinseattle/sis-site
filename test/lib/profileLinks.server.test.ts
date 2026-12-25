import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  db,
  resetDb,
  rollbackDb,
  setupDb,
  stubDbTransactions,
  teardownDb,
} from "~/test/db";
import { user } from "~/lib/db/schema";
import { getProfileLinks, profileLinksAction } from "~/lib/profileLinks.server";
import { deleteUser } from "~/lib/users.server";

vi.mock("~/lib/db", async () => await import("~/test/db"));

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(async () => {
  await resetDb();
  await db.insert(user).values([
    { id: "u1", name: "One", email: "one@example.com" },
    { id: "u2", name: "Two", email: "two@example.com" },
  ]);
});
afterEach(rollbackDb);

function save(userId: string, urls: string[]) {
  const formData = new FormData();
  formData.set(
    "links",
    JSON.stringify(urls.map((url) => ({ url, label: "" }))),
  );
  return profileLinksAction("updateProfileLinks", formData, userId);
}

const urlsOf = async (userId: string) =>
  (await getProfileLinks(userId)).map((link) => link.url);

describe("profileLinksAction", () => {
  it("ignores other actions", async () => {
    expect(
      await profileLinksAction("updateProfile", new FormData(), "u1"),
    ).toBeNull();
  });

  it("replaces only that member's links, keeping the submitted order", async () => {
    await save("u2", ["https://two.example.com"]);
    await save("u1", ["https://a.example.com", "https://b.example.com"]);
    await save("u1", ["https://b.example.com", "https://c.example.com"]);

    expect(await urlsOf("u1")).toEqual([
      "https://b.example.com",
      "https://c.example.com",
    ]);
    expect(await urlsOf("u2")).toEqual(["https://two.example.com"]);
  });

  it("saves nothing when any link is invalid", async () => {
    await save("u1", ["https://a.example.com"]);

    expect(
      await save("u1", ["https://b.example.com", "javascript:alert(1)"]),
    ).toHaveProperty("error");
    expect(await urlsOf("u1")).toEqual(["https://a.example.com"]);
  });

  it("clears the list, and links go away with their member", async () => {
    await save("u1", ["https://a.example.com"]);
    await save("u1", []);
    expect(await urlsOf("u1")).toEqual([]);

    await save("u2", ["https://two.example.com"]);
    await deleteUser("u2");
    expect(await urlsOf("u2")).toEqual([]);
  });
});
