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
import { posts, taggings, terms } from "~/lib/db/schema";
import { loader as listLoader } from "~/routes/posts/list";
import {
  loader as detailLoader,
  meta as detailMeta,
} from "~/routes/posts/detail";
import { loader as indexLoader } from "~/routes/posts/index";
import { loader as tagLoader } from "~/routes/tag";
import { loader as categoryLoader } from "~/routes/category";
import { loader as authorLoader } from "~/routes/author";
import { loader as legacyPostLoader } from "~/routes/legacy-post-redirect";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

function args(params: Record<string, string>) {
  const context = new Map();
  context.set(readDbContext, db);
  return {
    request: new Request("http://localhost/"),
    params,
    context,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

async function addPosts(count: number) {
  await db.insert(posts).values(
    Array.from({ length: count }, (_, i) => ({
      slug: `post-${String(i).padStart(2, "0")}`,
      title: `Post ${i}`,
      body: `Body ${i}`,
      // Later numbers are newer.
      publishedAt: new Date(Date.UTC(2013, 0, 1 + i)),
    })),
  );
}

async function rejection(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (e) {
    return e as Response;
  }
  throw new Error("expected the loader to throw");
}

describe("post list", () => {
  it("pages through the posts five at a time, newest first", async () => {
    await addPosts(12);

    const first = await listLoader(args({ page: "1" }));
    const last = await listLoader(args({ page: "3" }));

    expect(first.posts.map((p) => p.slug)).toEqual([
      "post-11",
      "post-10",
      "post-09",
      "post-08",
      "post-07",
    ]);
    expect(first).toMatchObject({
      totalPages: 3,
      hasPrev: false,
      hasNext: true,
    });
    expect(last.posts.map((p) => p.slug)).toEqual(["post-01", "post-00"]);
    expect(last).toMatchObject({
      currentPage: 3,
      hasPrev: true,
      hasNext: false,
    });
  });

  it("is not found past the last page, or for a page that isn't a number", async () => {
    await addPosts(6);

    for (const page of ["3", "0", "-1", "abc", "1.5"]) {
      expect((await rejection(listLoader(args({ page })))).status).toBe(404);
    }
  });

  it("shows an empty first page when there are no posts", async () => {
    const result = await listLoader(args({ page: "1" }));

    expect(result).toMatchObject({ posts: [], totalPages: 0, hasNext: false });
  });

  it("redirects /posts to the first page, permanently", () => {
    const response = indexLoader();

    expect(response.status).toBe(301);
    expect(response.headers.get("Location")).toBe("/posts/page/1");
  });
});

describe("post detail", () => {
  it("serves a published post and describes it for sharing", async () => {
    await db.insert(posts).values({
      slug: "hello",
      title: "Hello",
      body: "A post about **things**.",
      publishedAt: new Date("2013-08-25T00:00:00Z"),
      authorName: "Char Seawell",
      legacyAuthorLogin: "charseawell",
    });

    const { post } = await detailLoader(args({ id: "hello" }));
    const tags = detailMeta({
      loaderData: { post },
      location: { pathname: "/posts/hello" },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    expect(post.html).toContain("<strong>things</strong>");
    expect(tags).toContainEqual({
      name: "description",
      content: "A post about things.",
    });
    expect(tags).toContainEqual({ name: "author", content: "Char Seawell" });
  });

  it("is not found for a draft or a post that isn't there", async () => {
    await db.insert(posts).values({ slug: "draft", title: "Draft" });

    expect((await rejection(detailLoader(args({ id: "draft" })))).status).toBe(
      404,
    );
    expect((await rejection(detailLoader(args({ id: "nope" })))).status).toBe(
      404,
    );
  });
});

describe("archives", () => {
  async function tagged(kind: "tag" | "category", slug: string) {
    const [post] = await db
      .insert(posts)
      .values({
        slug: "one",
        title: "One",
        publishedAt: new Date("2013-01-01T00:00:00Z"),
        authorName: "Griffin",
        legacyAuthorLogin: "griffin",
      })
      .returning();
    const [term] = await db
      .insert(terms)
      .values({ kind, slug, name: slug })
      .returning();
    await db
      .insert(taggings)
      .values({ recordType: "post", recordId: post.id, termId: term.id });
  }

  it("lists a tag's posts, and 404s for one nobody has", async () => {
    await tagged("tag", "nwme");

    const result = await tagLoader(args({ tag: "nwme" }));

    expect(result.posts.map((p) => p.slug)).toEqual(["one"]);
    expect((await rejection(tagLoader(args({ tag: "x" })))).status).toBe(404);
  });

  it("lists a category's posts, and 404s for one nobody has", async () => {
    await tagged("category", "blog");

    const result = await categoryLoader(args({ category: "blog" }));

    expect(result.posts.map((p) => p.slug)).toEqual(["one"]);
    expect(
      (await rejection(categoryLoader(args({ category: "x" })))).status,
    ).toBe(404);
  });

  it("keeps a tag out of the category archive of the same name", async () => {
    await tagged("tag", "blog");

    expect(
      (await rejection(categoryLoader(args({ category: "blog" })))).status,
    ).toBe(404);
  });

  it("lists an author's posts under their name, and 404s for an unknown login", async () => {
    await tagged("tag", "nwme");

    const result = await authorLoader(args({ author: "griffin" }));

    expect(result.author).toBe("Griffin");
    expect(result.posts.map((p) => p.slug)).toEqual(["one"]);
    expect(
      (await rejection(authorLoader(args({ author: "nobody" })))).status,
    ).toBe(404);
  });
});

describe("legacy WordPress addresses", () => {
  beforeEach(async () => {
    await db.insert(posts).values([
      {
        slug: "podcast",
        title: "Podcast",
        publishedAt: new Date("2012-01-15T00:00:00Z"),
      },
      { slug: "draft", title: "Draft" },
    ]);
  });

  it("sends a dated permalink to the post, permanently", async () => {
    const response = await legacyPostLoader(
      args({ year: "2012", month: "01", slug: "podcast" }),
    );

    expect(response.status).toBe(301);
    expect(response.headers.get("Location")).toBe("/posts/podcast");
  });

  it("is not found when the date doesn't match, or the post is a draft or unknown", async () => {
    for (const params of [
      { year: "2012", month: "02", slug: "podcast" },
      { year: "2013", month: "01", slug: "podcast" },
      { year: "2012", month: "01", slug: "draft" },
      { year: "2012", month: "01", slug: "nope" },
      { year: "abcd", month: "01", slug: "podcast" },
    ]) {
      expect((await rejection(legacyPostLoader(args(params)))).status).toBe(
        404,
      );
    }
  });
});
