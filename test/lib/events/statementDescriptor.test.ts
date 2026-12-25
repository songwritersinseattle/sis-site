import { describe, it, expect } from "vitest";
import { eventTitleStatementDescriptorSuffix } from "~/lib/events/statementDescriptor";

describe("eventTitleStatementDescriptorSuffix", () => {
  it("uppercases the title", () => {
    expect(eventTitleStatementDescriptorSuffix("Open Mic Night")).toBe(
      "OPEN MIC NIGHT",
    );
  });

  it("truncates to fit alongside the SIS prefix within 22 characters", () => {
    // "SIS" (3) + "* " (2) + suffix must be <= 22, so the suffix maxes out
    // at 17 characters.
    const result = eventTitleStatementDescriptorSuffix(
      "A Truly Extraordinarily Long Event Title",
    );
    expect(result).toHaveLength(17);
    expect(result).toBe("A TRULY EXTRAORDI");
  });

  it("passes a short title through untruncated", () => {
    expect(eventTitleStatementDescriptorSuffix("Ukulele Jam")).toBe(
      "UKULELE JAM",
    );
  });

  it("strips characters Stripe disallows", () => {
    expect(eventTitleStatementDescriptorSuffix(`Songwriter's <Showcase>`)).toBe(
      "SONGWRITERS SHOWC",
    );
  });

  it("returns undefined when nothing but disallowed characters/digits remains", () => {
    expect(eventTitleStatementDescriptorSuffix("<<<>>>")).toBeUndefined();
    expect(eventTitleStatementDescriptorSuffix("12/25")).toBeUndefined();
  });

  it("returns undefined for a blank title", () => {
    expect(eventTitleStatementDescriptorSuffix("   ")).toBeUndefined();
  });
});
