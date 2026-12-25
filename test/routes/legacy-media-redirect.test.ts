import type { RouteConfigEntry } from "@react-router/dev/routes";
import { matchRoutes, type RouteObject } from "react-router";
import { describe, expect, it } from "vitest";
import routes from "~/routes";
import { loader } from "~/routes/legacy-media-redirect";

const BUCKET = "https://test-bucket.s3.us-east-1.amazonaws.com/";

const locationFor = (path: string) =>
  loader({
    request: new Request(`https://www.songwritersinseattle.com${path}`),
  } as Parameters<typeof loader>[0]).headers.get("location");

const toRouteObjects = (entries: RouteConfigEntry[]): RouteObject[] =>
  entries.map(
    (entry) =>
      ({
        id: entry.id ?? entry.file,
        path: entry.path,
        index: entry.index,
        children: entry.children && toRouteObjects(entry.children),
      }) as RouteObject,
  );

describe("legacy media redirect", () => {
  // Checked against the whole route table: the dated post addresses
  // (:year/:month/:slug) can outrank a splat
  it.each([
    "/audio/a.zip",
    "/images/a.jpg",
    "/post-content/images/a.jpg",
    "/posts/images/a.jpg",
    "/sis-brochure-2026.pdf",
    "/wp-content/gallery/a/b.jpg",
    "/wp-content/uploads/2011/08/a.jpg",
  ])("is the route that answers %s", async (path) => {
    const matches = matchRoutes(toRouteObjects(await routes), path);

    expect(matches?.at(-1)?.route.id).toMatch(/^legacy-media:/);
  });

  it.each([
    [
      "/wp-content/uploads/2011/08/a.jpg",
      "library/wp-content/uploads/2011/08/a.jpg",
    ],
    ["/images/a%20b+c.png?ver=2", "library/images/a%20b%2Bc.png"],
    ["/posts/images/a.jpg", "library/post-content/images/a.jpg"],
    ["/sis-brochure-2026.pdf", "library/sis-brochure-2026.pdf"],
  ])("sends %s to its copy", (path, key) => {
    expect(locationFor(path)).toBe(`${BUCKET}${key}`);
  });

  it("sends a logo to where it lives now", () => {
    expect(
      locationFor("/wp-content/uploads/2020/04/Logo_orange_transparent.png"),
    ).toBe("/brand/logo-orange.png");
  });
});
