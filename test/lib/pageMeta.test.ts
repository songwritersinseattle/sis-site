import { describe, it, expect } from "vitest";
import { pageMeta, siteUrl } from "~/lib/pageMeta";

describe("siteUrl", () => {
  it("prefixes the path with the production origin", () => {
    expect(siteUrl("/video")).toBe(
      "https://www.songwritersinseattle.com/video",
    );
  });

  it("passes through the root path", () => {
    expect(siteUrl("/")).toBe("https://www.songwritersinseattle.com/");
  });
});

describe("pageMeta", () => {
  it("builds the title/og:title/og:url/canonical shape", () => {
    expect(pageMeta({ title: "Video", path: "/video" })).toEqual([
      { title: "Video – Songwriters in Seattle" },
      { property: "og:title", content: "Video" },
      {
        property: "og:url",
        content: "https://www.songwritersinseattle.com/video",
      },
      {
        name: "canonical",
        tagName: "link",
        rel: "canonical",
        href: "https://www.songwritersinseattle.com/video",
      },
    ]);
  });

  it("falls back to the bare site name, no dash suffix, when title is omitted", () => {
    const result = pageMeta({ path: "/" });
    expect(result[0]).toEqual({ title: "Songwriters in Seattle" });
    expect(result[1]).toEqual({
      property: "og:title",
      content: "Songwriters in Seattle",
    });
  });

  it("does the same for a null or undefined title", () => {
    expect(pageMeta({ title: null, path: "/" })[0]).toEqual({
      title: "Songwriters in Seattle",
    });
    expect(pageMeta({ title: undefined, path: "/" })[0]).toEqual({
      title: "Songwriters in Seattle",
    });
  });

  it("appends extra descriptors after the base four", () => {
    const result = pageMeta(
      { title: "Some Post", path: "/posts/some-post" },
      { name: "description", content: "An excerpt" },
      { property: "og:type", content: "article" },
    );
    expect(result).toHaveLength(6);
    expect(result.slice(4)).toEqual([
      { name: "description", content: "An excerpt" },
      { property: "og:type", content: "article" },
    ]);
  });
});
