import { describe, it, expect } from "vitest";
import {
  ACTIONS,
  CONTENT_SUBJECTS,
  abilityFromRules,
  createAbilityBuilder,
  defineAbilitiesFor,
} from "~/lib/abilities";
import { AbilityRulesSchema } from "~/lib/api-types/current-user";

describe("defineAbilitiesFor", () => {
  it.each(CONTENT_SUBJECTS)(
    "lets a superadmin do everything to %s",
    (subject) => {
      const ability = defineAbilitiesFor({ roles: ["superadmin"] });
      for (const action of ACTIONS) {
        expect(ability.canAll(action, subject)).toBe(true);
      }
    },
  );

  it("grants nothing to unknown roles, no roles, or no user", () => {
    for (const user of [
      { roles: ["some_future_role"] },
      { roles: [] },
      {},
      null,
      undefined,
    ]) {
      const ability = defineAbilitiesFor(user);
      expect(ability.rules).toEqual([]);
      expect(ability.canAll("read", "Page")).toBe(false);
    }
  });

  it("gives the series-admin roles every event, series and request review", () => {
    for (const role of ["superadmin", "showcase_request_admin"]) {
      const ability = defineAbilitiesFor({ roles: [role] });
      expect(ability.canAll("manage", "Event")).toBe(true);
      expect(ability.canAll("manage", "EventSeries")).toBe(true);
      expect(ability.canAll("review", "RegistrationRequest")).toBe(true);
    }
  });

  it("gives other roles nothing about events, series or review", () => {
    for (const role of ["banner_admin"]) {
      const ability = defineAbilitiesFor({ roles: [role] });
      expect(ability.canAll("manage", "Event")).toBe(false);
      expect(ability.canAny("manage", "Event")).toBe(false);
      expect(ability.canAny("review", "RegistrationRequest")).toBe(false);
    }
  });
});

describe("serialized rules", () => {
  it("survive the wire schema and rebuild an equivalent ability", () => {
    const server = defineAbilitiesFor({ roles: ["superadmin"] });
    const wire = AbilityRulesSchema.parse(
      JSON.parse(JSON.stringify(server.rules)),
    );
    const client = abilityFromRules(wire);

    for (const subject of CONTENT_SUBJECTS) {
      for (const action of ACTIONS) {
        expect(client.canAll(action, subject)).toBe(
          server.canAll(action, subject),
        );
      }
    }
    expect(client.canAll("review", "RegistrationRequest")).toBe(true);
    expect(client.canAll("manage", "Event")).toBe(true);
  });

  it("rejects a rule naming an unknown action or subject", () => {
    expect(() =>
      AbilityRulesSchema.parse([{ action: "explode", subject: "Page" }]),
    ).toThrow(/invalid input/i);
    expect(() =>
      AbilityRulesSchema.parse([{ action: "read", subject: "Spaceship" }]),
    ).toThrow(/invalid input/i);
  });
});

// The sections behind /admin (content management has its own describe above).
const ADMIN_AREAS = [
  "User",
  "EventSeries",
  "Banner",
  "ClassifiedCategory",
  "EventCategory",
  "Coupon",
] as const;

// Every combination of the three admin roles, including none.
function roleCombinations(): string[][] {
  const roles = ["superadmin", "showcase_request_admin", "banner_admin"];
  return Array.from({ length: 1 << roles.length }, (_, mask) =>
    roles.filter((_, bit) => mask & (1 << bit)),
  );
}

describe("admin access", () => {
  it("lets each admin role in, and no one else", () => {
    const access = (roles: string[]) =>
      defineAbilitiesFor({ roles }).canAll("access", "Admin");

    expect(access(["superadmin"])).toBe(true);
    expect(access(["showcase_request_admin"])).toBe(true);
    expect(access(["banner_admin"])).toBe(true);
    expect(access([])).toBe(false);
    expect(defineAbilitiesFor(null).canAll("access", "Admin")).toBe(false);
  });

  it("gives each admin role only its own sections", () => {
    const sections = (roles: string[]) =>
      ADMIN_AREAS.filter((area) =>
        defineAbilitiesFor({ roles }).canAll("manage", area),
      );

    expect(sections(["superadmin"])).toEqual([...ADMIN_AREAS]);
    expect(sections(["showcase_request_admin"])).toEqual(["EventSeries"]);
    expect(sections(["banner_admin"])).toEqual(["Banner"]);
  });

  it("never lets someone manage a section without being able to enter /admin", () => {
    const stranded = roleCombinations().filter((held) => {
      const ability = defineAbilitiesFor({ roles: held });
      return (
        ADMIN_AREAS.some((area) => ability.canAll("manage", area)) &&
        !ability.canAll("access", "Admin")
      );
    });

    expect(stranded).toEqual([]);
  });
});

describe("canAll, canOne and canAny", () => {
  function abilityWith(
    define: (b: ReturnType<typeof createAbilityBuilder>) => void,
  ) {
    const builder = createAbilityBuilder();
    define(builder);
    return builder.build();
  }

  it("canAll is true only for a rule with no conditions", () => {
    const everything = abilityWith(({ can }) => can("update", "Post"));
    const someOnly = abilityWith(({ can }) =>
      can("update", "Post", { authorId: "u1" }),
    );
    const nothing = abilityWith(() => {});

    expect(everything.canAll("update", "Post")).toBe(true);
    expect(someOnly.canAll("update", "Post")).toBe(false);
    expect(nothing.canAll("update", "Post")).toBe(false);
  });

  it("treats an empty conditions object like no conditions", () => {
    const ability = abilityWith(({ can }) => can("update", "Post", {}));
    expect(ability.canAll("update", "Post")).toBe(true);
  });

  it("canAll honours the manage wildcard and only for the asked-about type", () => {
    const ability = abilityWith(({ can }) => can("manage", "Post"));
    expect(ability.canAll("delete", "Post")).toBe(true);
    expect(ability.canAll("delete", "Page")).toBe(false);
  });

  it("a record-limited rule, such as a host's, never satisfies canAll but does canOne and canAny", () => {
    const host = abilityWith(({ can }) =>
      can("manage", "EventSeries", { id: 5 }),
    );

    expect(host.canAll("manage", "EventSeries")).toBe(false);
    expect(host.canOne("manage", "EventSeries", { id: 5 })).toBe(true);
    expect(host.canOne("manage", "EventSeries", { id: 6 })).toBe(false);
    expect(host.canAny("manage", "EventSeries")).toBe(true);
  });

  it("an unconditional rule answers every record", () => {
    const admin = abilityWith(({ can }) => can("manage", "EventSeries"));
    expect(admin.canOne("manage", "EventSeries", { id: 6 })).toBe(true);
    expect(admin.canAny("manage", "EventSeries")).toBe(true);
  });

  it("an exception, even a conditional one, rules out canAll", () => {
    const ability = abilityWith(({ can, cannot }) => {
      can("update", "Post");
      cannot("update", "Post", { archived: true });
    });

    expect(ability.canAll("update", "Post")).toBe(false);
    expect(ability.canOne("update", "Post", { archived: false })).toBe(true);
    expect(ability.canOne("update", "Post", { archived: true })).toBe(false);
  });

  it("a later unconditional rule overrides an earlier exception", () => {
    const ability = abilityWith(({ can, cannot }) => {
      cannot("update", "Post", { archived: true });
      can("update", "Post");
    });
    expect(ability.canAll("update", "Post")).toBe(true);
  });

  it("canAny is false when there is no rule at all", () => {
    expect(abilityWith(() => {}).canAny("read", "Post")).toBe(false);
  });

  it("canOne leaves the record it is given untouched", () => {
    const post = { id: 1 };
    abilityWith(({ can }) => can("update", "Post")).canOne(
      "update",
      "Post",
      post,
    );
    expect(Object.getOwnPropertySymbols(post)).toEqual([]);
    expect(Object.getOwnPropertyNames(post)).toEqual(["id"]);
  });

  it("AppAbility has no raw can", () => {
    const ability = defineAbilitiesFor(null);
    expect("can" in ability).toBe(false);
    expect("cannot" in ability).toBe(false);
  });
});

describe("ownership rules", () => {
  const mine = { userId: "u1" };
  const theirs = { userId: "u2" };

  it("lets a signed-in user act on their own registrations, requests and payments", () => {
    const ability = defineAbilitiesFor({ id: "u1", roles: [] });
    expect(ability.canOne("update", "Registration", mine)).toBe(true);
    expect(ability.canOne("delete", "Registration", mine)).toBe(true);
    expect(ability.canOne("update", "RegistrationRequest", mine)).toBe(true);
    expect(ability.canOne("delete", "RegistrationRequest", mine)).toBe(true);
    expect(ability.canOne("read", "Payment", mine)).toBe(true);
  });

  it("does not let them act on anyone else's", () => {
    const ability = defineAbilitiesFor({ id: "u1", roles: [] });
    expect(ability.canOne("update", "Registration", theirs)).toBe(false);
    expect(ability.canOne("delete", "Registration", theirs)).toBe(false);
    expect(ability.canOne("update", "RegistrationRequest", theirs)).toBe(false);
    expect(ability.canOne("delete", "RegistrationRequest", theirs)).toBe(false);
    expect(ability.canOne("read", "Payment", theirs)).toBe(false);
  });

  it("never answers for every row, so it can't be mistaken for an admin", () => {
    const ability = defineAbilitiesFor({ id: "u1", roles: [] });
    expect(ability.canAll("update", "Registration")).toBe(false);
    expect(ability.canAll("delete", "Registration")).toBe(false);
    expect(ability.canAll("read", "Payment")).toBe(false);
  });

  it("gives nothing to someone signed out", () => {
    const ability = defineAbilitiesFor(null);
    expect(ability.canAny("update", "Registration")).toBe(false);
    expect(ability.canAny("read", "Payment")).toBe(false);
  });

  it("lets the series-admin roles cancel anyone's registration, but not edit it", () => {
    const ability = defineAbilitiesFor({ id: "a1", roles: ["superadmin"] });
    expect(ability.canOne("delete", "Registration", theirs)).toBe(true);
    expect(ability.canOne("update", "Registration", theirs)).toBe(false);
  });
});

describe("classified ad rules", () => {
  const mine = { posterId: "u1" };
  const theirs = { posterId: "u2" };

  it("lets the poster do everything with their own ad, and nothing with another's", () => {
    const ability = defineAbilitiesFor({ id: "u1", roles: [] });
    expect(ability.canOne("update", "ClassifiedAd", mine)).toBe(true);
    expect(ability.canOne("manage", "ClassifiedAd", mine)).toBe(true);
    expect(ability.canOne("update", "ClassifiedAd", theirs)).toBe(false);
    expect(ability.canOne("manage", "ClassifiedAd", theirs)).toBe(false);
    expect(ability.canAll("update", "ClassifiedAd")).toBe(false);
  });

  it("lets a superadmin edit anyone's ad but not manage it", () => {
    const ability = defineAbilitiesFor({ id: "a1", roles: ["superadmin"] });
    expect(ability.canOne("update", "ClassifiedAd", theirs)).toBe(true);
    expect(ability.canAll("update", "ClassifiedAd")).toBe(true);
    expect(ability.canOne("manage", "ClassifiedAd", theirs)).toBe(false);
  });

  it("leaves the other admin roles out", () => {
    for (const role of ["banner_admin", "showcase_request_admin"]) {
      const ability = defineAbilitiesFor({ id: "a1", roles: [role] });
      expect(ability.canOne("update", "ClassifiedAd", theirs)).toBe(false);
    }
  });
});

describe("conversation and comment rules", () => {
  it("lets a participant read and reply, and no one else", () => {
    const participant = defineAbilitiesFor({ id: "u1", roles: [] });
    const inThread = { participantUserIds: ["u1", "u2"] };
    const notInThread = { participantUserIds: ["u2", "u3"] };

    expect(participant.canOne("read", "Conversation", inThread)).toBe(true);
    expect(participant.canOne("update", "Conversation", inThread)).toBe(true);
    expect(participant.canOne("read", "Conversation", notInThread)).toBe(false);
    expect(
      participant.canOne("read", "Conversation", { participantUserIds: [] }),
    ).toBe(false);
    expect(participant.canAll("read", "Conversation")).toBe(false);
  });

  it("gives nobody a way into a conversation by role", () => {
    const admin = defineAbilitiesFor({ id: "a1", roles: ["superadmin"] });
    expect(
      admin.canOne("read", "Conversation", { participantUserIds: ["u2"] }),
    ).toBe(false);
  });

  it("lets only a superadmin moderate comments", () => {
    expect(
      defineAbilitiesFor({ id: "a1", roles: ["superadmin"] }).canAll(
        "manage",
        "Comment",
      ),
    ).toBe(true);
    for (const role of ["banner_admin", "showcase_request_admin"]) {
      expect(
        defineAbilitiesFor({ id: "a1", roles: [role] }).canAny(
          "manage",
          "Comment",
        ),
      ).toBe(false);
    }
    expect(
      defineAbilitiesFor({ id: "u1", roles: [] }).canAny("manage", "Comment"),
    ).toBe(false);
  });
});

describe("profile rules", () => {
  it("lets a signed-in user read their own user record and no one else's", () => {
    const ability = defineAbilitiesFor({ id: "u1", roles: [] });
    expect(ability.canOne("read", "User", { id: "u1" })).toBe(true);
    expect(ability.canOne("read", "User", { id: "u2" })).toBe(false);
    expect(ability.canAll("read", "User")).toBe(false);
  });

  it("lets a user admin read everyone's, and no one else's by role", () => {
    const admin = defineAbilitiesFor({ id: "a1", roles: ["superadmin"] });
    expect(admin.canOne("read", "User", { id: "u2" })).toBe(true);
    for (const role of ["banner_admin", "showcase_request_admin"]) {
      const other = defineAbilitiesFor({ id: "a1", roles: [role] });
      expect(other.canOne("read", "User", { id: "u2" })).toBe(false);
    }
  });
});

describe("impersonation rules", () => {
  const superadmin = () =>
    defineAbilitiesFor({ id: "admin", roles: ["superadmin"] });
  const asMember = { targetUserId: "u2", targetRoles: [] as string[] };

  it("lets a superadmin view as an ordinary member", () => {
    expect(superadmin().canOne("create", "Impersonation", asMember)).toBe(true);
    expect(
      superadmin().canOne("create", "Impersonation", {
        targetUserId: "u3",
        targetRoles: ["banner_admin", "showcase_request_admin"],
      }),
    ).toBe(true);
  });

  it("refuses a superadmin viewing as themselves or as another superadmin", () => {
    expect(
      superadmin().canOne("create", "Impersonation", {
        targetUserId: "admin",
        targetRoles: ["superadmin"],
      }),
    ).toBe(false);
    expect(
      superadmin().canOne("create", "Impersonation", {
        targetUserId: "admin",
        targetRoles: [],
      }),
    ).toBe(false);
    expect(
      superadmin().canOne("create", "Impersonation", {
        targetUserId: "other-admin",
        targetRoles: ["superadmin", "banner_admin"],
      }),
    ).toBe(false);
  });

  it("gives nobody else the ability, whatever else they may manage", () => {
    for (const roles of [
      [],
      ["banner_admin"],
      ["showcase_request_admin"],
      ["banner_admin", "showcase_request_admin"],
    ]) {
      const ability = defineAbilitiesFor({ id: "u1", roles });
      expect(ability.canAny("create", "Impersonation")).toBe(false);
    }
    expect(defineAbilitiesFor(null).canAny("create", "Impersonation")).toBe(
      false,
    );
  });

  it("is not something `manage User` grants", () => {
    const ability = abilityFromRules([{ action: "manage", subject: "User" }]);
    expect(ability.canOne("create", "Impersonation", asMember)).toBe(false);
  });
});
