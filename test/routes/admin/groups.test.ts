import { describe, expect, it } from "vitest";
import { adminGroups, adminLinks } from "~/components/adminNavigation";
import { loader as movedLoader } from "~/routes/admin/moved-redirect";
import { defineAbilitiesFor } from "~/lib/abilities";

function redirectFor(path: string) {
  const url = new URL(`http://localhost${path}`);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return movedLoader({ url } as any).headers.get("Location");
}

describe("admin groups", () => {
  it("gives a banner admin only the Banners tab of the CMS", () => {
    const ability = defineAbilitiesFor({ id: "u1", roles: ["banner_admin"] });

    expect(
      adminGroups(ability).map((g) => [g.title, g.tabs.map((t) => t.title)]),
    ).toEqual([["CMS", ["Banners"]]]);
    expect(adminLinks(ability)).toEqual([
      { title: "CMS", path: "/admin/cms/banners" },
    ]);
  });

  it("puts each moderation queue with what it moderates", () => {
    const groups = adminGroups(
      defineAbilitiesFor({ id: "u1", roles: ["superadmin"] }),
    );
    const paths = groups.flatMap((g) => g.tabs.map((t) => t.path));

    expect(paths).toContain("/admin/events/comments");
    expect(paths).toContain("/admin/classifieds/reports");
    expect(paths).toContain("/admin/users/message-reports");
  });
});

describe("old admin addresses", () => {
  it("redirect to the grouped ones, keeping the rest of the URL", () => {
    expect(redirectFor("/admin/message-reports")).toBe(
      "/admin/users/message-reports",
    );
    expect(redirectFor("/admin/series/4/edit?tab=hosts")).toBe(
      "/admin/events/series/4/edit?tab=hosts",
    );
  });
});
