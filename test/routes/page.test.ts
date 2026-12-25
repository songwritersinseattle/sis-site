import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import { db, resetDb, rollbackDb, setupDb, teardownDb } from "~/test/db";
import { readDbContext } from "~/lib/db-context";
import { pages } from "~/lib/db/schema";
import { loader } from "~/routes/page";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

function makeArgs(slug: string) {
  const context = new Map();
  context.set(readDbContext, db);
  return {
    request: new Request(`http://localhost/${slug}`),
    params: { id: slug },
    context,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

describe("page loader", () => {
  it("serves a published page from the database", async () => {
    await db
      .insert(pages)
      .values({ slug: "about", title: "About us", body: "Hello." });

    const result = await loader(makeArgs("about"));

    expect(result.page).toMatchObject({
      slug: "about",
      title: "About us",
    });
  });

  it("is a 404, for a draft or a page that doesn't exist", async () => {
    await db
      .insert(pages)
      .values({ slug: "soon", title: "Soon", published: false });

    await expect(loader(makeArgs("soon"))).rejects.toMatchObject({
      status: 404,
    });
    await expect(loader(makeArgs("nope"))).rejects.toMatchObject({
      status: 404,
    });
  });
});
