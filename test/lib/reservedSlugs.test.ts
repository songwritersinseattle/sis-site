import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  STATIC_TOP_LEVEL_NAMES,
  isReservedSlug,
  reservedSlugs,
} from "~/lib/reservedSlugs";

describe("isReservedSlug", () => {
  it.each([
    "events", // a route, and a page of that name exists in the old content
    "admin", // a layout's child routes
    "api", // only has children with deeper paths
    "tag",
    "page",
    "login",
    "posts",
    "images", // a folder in public/
    "Events", // routes ignore case
  ])("reserves %s", (slug) => {
    expect(isReservedSlug(slug)).toBe(true);
  });

  it("leaves the slugs of ordinary pages free", () => {
    expect(isReservedSlug("about")).toBe(false);
    expect(isReservedSlug("faq")).toBe(false);
    expect(isReservedSlug("nwme-voting")).toBe(false);
  });

  it("never reserves the catch-alls", () => {
    expect(reservedSlugs()).not.toContain("*");
    expect(reservedSlugs().some((name) => name.startsWith(":"))).toBe(false);
  });
});

describe("STATIC_TOP_LEVEL_NAMES", () => {
  it("covers everything in public/", () => {
    const inPublic = readdirSync(path.join(process.cwd(), "public")).filter(
      (name) => !name.startsWith("."),
    );

    expect(inPublic.filter((name) => !isReservedSlug(name))).toEqual([]);
    for (const name of inPublic) {
      expect(STATIC_TOP_LEVEL_NAMES).toContain(name);
    }
  });
});
