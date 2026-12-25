import { describe, it, expect } from "vitest";
import { impersonatedByOf } from "~/lib/impersonation";

describe("impersonatedByOf", () => {
  it("is the admin's id for an impersonation session", () => {
    expect(impersonatedByOf({ id: "s1", impersonatedBy: "admin1" })).toBe(
      "admin1",
    );
  });

  it.each([
    ["an ordinary session", { id: "s1", impersonatedBy: null }],
    ["a session with no such field", { id: "s1" }],
    ["an empty string", { id: "s1", impersonatedBy: "" }],
    ["a non-string", { id: "s1", impersonatedBy: 7 }],
    ["no session", null],
    ["an undefined session", undefined],
  ])("is null for %s", (_label, session) => {
    expect(impersonatedByOf(session)).toBeNull();
  });
});
