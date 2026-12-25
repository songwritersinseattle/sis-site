import { describe, it, expect } from "vitest";
import { slugify } from "~/lib/slugify";

describe("slugify", () => {
  it("lowercases and hyphenates spaces", () => {
    expect(slugify("Couth Buzzard")).toBe("couth-buzzard");
  });

  it("trims leading and trailing whitespace", () => {
    expect(slugify("  Couth Buzzard  ")).toBe("couth-buzzard");
  });

  it("strips punctuation", () => {
    expect(slugify("Couth Buzzard!")).toBe("couth-buzzard");
  });

  it("collapses repeated whitespace into one hyphen", () => {
    expect(slugify("Couth   Buzzard")).toBe("couth-buzzard");
  });

  it("collapses repeated hyphens into one", () => {
    expect(slugify("Couth--Buzzard")).toBe("couth-buzzard");
  });

  it("preserves existing single hyphens", () => {
    expect(slugify("Open-Mic Night")).toBe("open-mic-night");
  });
});
