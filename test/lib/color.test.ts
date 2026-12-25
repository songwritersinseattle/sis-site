import { describe, it, expect } from "vitest";
import { contrastingTextColor, isLightColor } from "~/lib/color";

describe("contrastingTextColor", () => {
  it("picks white text on a dark background", () => {
    expect(contrastingTextColor("#c43d00")).toBe("#ffffff");
  });

  it("picks black text on a light background", () => {
    expect(contrastingTextColor("#f5f542")).toBe("#000000");
  });

  it("handles 3-digit hex shorthand", () => {
    expect(contrastingTextColor("#fff")).toBe("#000000");
    expect(contrastingTextColor("#000")).toBe("#ffffff");
  });

  it("handles hex without a leading #", () => {
    expect(contrastingTextColor("ffffff")).toBe("#000000");
  });

  it("handles named CSS colors", () => {
    expect(contrastingTextColor("yellow")).toBe("#000000");
    expect(contrastingTextColor("purple")).toBe("#ffffff");
  });

  it("handles rgb() and hsl() strings", () => {
    expect(contrastingTextColor("rgb(196, 61, 0)")).toBe("#ffffff");
    expect(contrastingTextColor("hsl(60, 91%, 64%)")).toBe("#000000");
  });

  it("falls back to white for an unparseable color", () => {
    expect(contrastingTextColor("not-a-color")).toBe("#ffffff");
  });
});

describe("isLightColor", () => {
  it("is true for colors that are faint against white", () => {
    expect(isLightColor("#f5f542")).toBe(true);
    expect(isLightColor("#22c55e")).toBe(true);
  });

  it("is false for colors that stand out against white", () => {
    expect(isLightColor("#c43d00")).toBe(false);
    expect(isLightColor("#6b7280")).toBe(false);
  });

  it("is false for an unparseable color", () => {
    expect(isLightColor("not-a-color")).toBe(false);
  });
});
