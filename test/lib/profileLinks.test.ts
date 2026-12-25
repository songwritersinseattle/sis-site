import { describe, expect, it } from "vitest";
import {
  platformForUrl,
  profileLinksCodec,
  profileLinksErrorMessage,
  profileLinkText,
} from "~/lib/profileLinks";

function decode(rows: { url: string; label?: string }[]) {
  return profileLinksCodec.safeDecode(
    JSON.stringify(rows.map((row) => ({ label: "", ...row }))),
  );
}

describe("profileLinksCodec", () => {
  it("adds a missing scheme and turns a blank label into null", () => {
    expect(decode([{ url: " me.bandcamp.com ", label: " " }]).data).toEqual([
      { url: "https://me.bandcamp.com", label: null },
    ]);
  });

  it.each(["javascript:alert(1)", "mailto:a@example.com", "nonsense", ""])(
    "rejects %j",
    (url) => {
      expect(decode([{ url }]).success).toBe(false);
    },
  );

  it("names the link with the problem", () => {
    const result = decode([{ url: "example.com" }, { url: "" }]);
    expect(profileLinksErrorMessage(result.error!)).toMatch(/^Link 2: /);
  });

  it("has no limit on the number of links", () => {
    const rows = Array.from({ length: 200 }, (_, i) => ({
      url: `example.com/${i}`,
    }));
    expect(decode(rows).data).toHaveLength(200);
  });
});

describe("platformForUrl", () => {
  it.each([
    ["www.instagram.com/me", "instagram"],
    ["https://youtu.be/abc", "youtube"],
    ["https://music.apple.com/us/artist/1", "appleMusic"],
    ["https://mastodon.social/@me", "mastodon"],
    ["https://example.com", "website"],
    ["inst", "website"],
  ])("reads %s as %s", (url, platform) => {
    expect(platformForUrl(url)).toBe(platform);
  });

  it.each([
    "https://example.com/facebook.com",
    "https://notfacebook.com/me",
    "https://facebook.com.example.com/me",
    "https://facebook.com@example.com/me",
  ])("doesn't take %s for Facebook", (url) => {
    expect(platformForUrl(url)).toBe("website");
  });
});

describe("profileLinkText", () => {
  it("prefers the label, then the platform name or website hostname", () => {
    const url = "https://www.example.com/me";
    expect(profileLinkText({ url, label: "Hi" })).toBe("Hi");
    expect(profileLinkText({ url, label: null })).toBe("example.com");
    expect(
      profileLinkText({ url: "https://me.bandcamp.com", label: null }),
    ).toBe("Bandcamp");
  });
});
