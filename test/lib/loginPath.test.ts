import { describe, expect, it } from "vitest";
import { loginPath } from "~/lib/loginPath";

describe("loginPath", () => {
  it("returns to the current page after logging in", () => {
    expect(loginPath("/events/43", "")).toBe("/login?redirect=%2Fevents%2F43");
    expect(loginPath("/", "?month=2027-01")).toBe(
      "/login?redirect=%2F%3Fmonth%3D2027-01",
    );
  });

  it("links the login page to itself, not to a copy wrapped around it", () => {
    expect(loginPath("/login", "")).toBe("/login");
    expect(loginPath("/login", "?redirect=%2Fevents%2F43")).toBe(
      "/login?redirect=%2Fevents%2F43",
    );
  });

  it("gives the same link however many times it is followed", () => {
    const first = loginPath("/login", "?redirect=%2Fevents%2F43");
    const [pathname, search] = first.split("?");
    expect(loginPath(pathname, `?${search}`)).toBe(first);
  });
});
