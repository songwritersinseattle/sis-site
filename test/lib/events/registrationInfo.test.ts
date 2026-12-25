import { describe, it, expect } from "vitest";
import {
  answersForDisplay,
  parseRegistrationAdditionalInfo,
  resolveApplicantIdentity,
  normalizeWebUrl,
  displayHost,
  type TierFieldLike,
} from "~/lib/events/registrationInfo";

describe("parseRegistrationAdditionalInfo", () => {
  it("reads today's shape as-is", () => {
    const result = parseRegistrationAdditionalInfo({
      answers: { artistName: "The Band", email: "band@example.com" },
      preferredDate: "2026-06-13",
    });

    expect(result).toEqual({
      answers: { artistName: "The Band", email: "band@example.com" },
      preferredDate: "2026-06-13",
    });
  });

  it("treats a legacy blob's non-system keys as its answers map", () => {
    const result = parseRegistrationAdditionalInfo({
      artistName: "The Band",
      email: "band@example.com",
      contactName: "Jane",
      preferredDate: "2026-06-13",
    });

    expect(result).toEqual({
      answers: {
        artistName: "The Band",
        email: "band@example.com",
        contactName: "Jane",
      },
      preferredDate: "2026-06-13",
    });
  });

  it("drops a leftover akismetSpamScore instead of treating it as an answer", () => {
    const result = parseRegistrationAdditionalInfo({
      answers: { artistName: "The Band" },
      preferredDate: "2026-06-13",
      akismetSpamScore: 2,
    });
    expect(result).toEqual({
      answers: { artistName: "The Band" },
      preferredDate: "2026-06-13",
    });

    const legacyResult = parseRegistrationAdditionalInfo({
      artistName: "The Band",
      preferredDate: "2026-06-13",
      akismetSpamScore: 5,
    });
    expect(legacyResult).toEqual({
      answers: { artistName: "The Band" },
      preferredDate: "2026-06-13",
    });
  });

  it("degrades to an empty answers map for null, undefined, or garbage input", () => {
    expect(parseRegistrationAdditionalInfo(null)).toEqual({ answers: {} });
    expect(parseRegistrationAdditionalInfo(undefined)).toEqual({
      answers: {},
    });
    expect(parseRegistrationAdditionalInfo("not an object")).toEqual({
      answers: {},
    });
    expect(parseRegistrationAdditionalInfo(["array"])).toEqual({
      answers: {},
    });
  });
});

describe("resolveApplicantIdentity", () => {
  const fields: TierFieldLike[] = [
    { slug: "stageName", label: "Stage Name", role: "name" },
    { slug: "contact", label: "Contact Email", role: "email" },
    { slug: "site", label: "Web Site", role: "url" },
    { slug: "genre", label: "Genre", role: null },
  ];

  it("resolves name/email/url from whichever fields the admin marked with each role", () => {
    const result = resolveApplicantIdentity(fields, {
      stageName: "The Band",
      contact: "band@example.com",
      site: "https://example.com",
      genre: "Folk",
    });

    expect(result).toEqual({
      name: "The Band",
      email: "band@example.com",
      url: "https://example.com",
    });
  });

  it("fixes up a scheme-less link and drops one that can't be a link", () => {
    expect(
      resolveApplicantIdentity(fields, { site: "example.com/band" }).url,
    ).toBe("https://example.com/band");
    expect(
      resolveApplicantIdentity(fields, { site: "see my instagram" }).url,
    ).toBeNull();
  });

  it("falls back to '—' for name/email and null for url when unanswered", () => {
    const result = resolveApplicantIdentity(fields, {
      stageName: null,
      contact: null,
      site: null,
      genre: "Folk",
    });

    expect(result).toEqual({ name: "—", email: "—", url: null });
  });

  it("falls back to '—'/null when the tier has no field for a role at all", () => {
    const result = resolveApplicantIdentity([], { anything: "value" });

    expect(result).toEqual({ name: "—", email: "—", url: null });
  });
});

describe("normalizeWebUrl", () => {
  it("adds https:// to a bare domain, with or without www or a path", () => {
    expect(normalizeWebUrl("example.com")).toBe("https://example.com");
    expect(normalizeWebUrl("www.example.com/band")).toBe(
      "https://www.example.com/band",
    );
    expect(normalizeWebUrl("example.com:8080/x")).toBe(
      "https://example.com:8080/x",
    );
    expect(normalizeWebUrl("//example.com")).toBe("https://example.com");
  });

  it("leaves an http(s) link alone apart from trimming", () => {
    expect(normalizeWebUrl("  https://example.com/a?b=1 ")).toBe(
      "https://example.com/a?b=1",
    );
    expect(normalizeWebUrl("HTTP://Example.com")).toBe("HTTP://Example.com");
  });

  it("returns null for blanks, free text, single words and non-http schemes", () => {
    for (const bad of [
      "",
      "   ",
      null,
      undefined,
      "my website",
      "band",
      "javascript:alert(1)",
      "data:text/html,hi",
      "mailto:band@example.com",
      "ftp://example.com",
    ]) {
      expect(normalizeWebUrl(bad)).toBeNull();
    }
  });
});

describe("displayHost", () => {
  it("shows the hostname without www", () => {
    expect(displayHost("https://www.example.com/band")).toBe("example.com");
  });
});

describe("answersForDisplay", () => {
  const fields: TierFieldLike[] = [
    { slug: "stageName", label: "Stage Name", role: "name" },
    { slug: "contact", label: "Contact Email", role: "email" },
    { slug: "genre", label: "Genre", role: null },
    { slug: "notes", label: "Anything else?", role: null },
  ];

  it("excludes role-tagged fields, keeping only generic answers in configured order", () => {
    const result = answersForDisplay(fields, {
      stageName: "The Band",
      contact: "band@example.com",
      genre: "Folk",
      notes: null,
    });

    expect(result).toEqual([
      { slug: "genre", label: "Genre", value: "Folk" },
      { slug: "notes", label: "Anything else?", value: null },
    ]);
  });
});
