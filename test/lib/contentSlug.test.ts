import { describe, expect, it } from "vitest";
import { isValidContentSlug, slugFromTitle } from "~/lib/contentSlug";

describe("isValidContentSlug", () => {
  it.each(["about", "nwme-voting", "2015_sis_awards_rules", "a1", "x"])(
    "accepts %s",
    (slug) => {
      expect(isValidContentSlug(slug)).toBe(true);
    },
  );

  it.each([
    "",
    "About",
    "two words",
    "a/b",
    "-leading",
    "trailing-",
    "double--hyphen",
    "dot.dot",
    "ünï",
  ])("refuses %j", (slug) => {
    expect(isValidContentSlug(slug)).toBe(false);
  });
});

describe("slugFromTitle", () => {
  it("lowercases and joins words with hyphens", () => {
    expect(slugFromTitle("Frequently Asked Questions!")).toBe(
      "frequently-asked-questions",
    );
  });

  it("drops accents and collapses punctuation", () => {
    expect(slugFromTitle("  Café -- Open Mic (2026)  ")).toBe(
      "cafe-open-mic-2026",
    );
  });

  it("is empty when the title has no letters or digits", () => {
    expect(slugFromTitle("???")).toBe("");
  });

  it("always makes a valid slug, or nothing", () => {
    for (const title of ["Hello, World", "a_b c", "---", "Zoë's 5th"]) {
      const slug = slugFromTitle(title);
      expect(slug === "" || isValidContentSlug(slug)).toBe(true);
    }
  });
});
