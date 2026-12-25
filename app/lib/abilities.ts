/**
 * The app's authorization vocabulary and the rules that follow from a user's
 * roles. See agent-docs/authorization.md.
 *
 * This module is deliberately pure and client-safe (no database, no server
 * imports): the server builds an ability from it, ships `ability.rules` to the
 * browser in the current-user payload, and the browser rebuilds an ability
 * from those rules, so the same check reads the same way on both sides.
 *
 * App code never calls CASL's `can`. Its bare form means "at least one
 * record", which reads like "all of them", so `AppAbility` makes every check
 * say which question it asks: `canAll`, `canOne` or `canAny`.
 */
import {
  AbilityBuilder,
  createMongoAbility,
  subject,
  type ForcedSubject,
  type MongoAbility,
} from "@casl/ability";

// "manage" is CASL's wildcard action (it matches every other action).
// "access" is for places rather than records: entering the admin area.
export const ACTIONS = [
  "manage",
  "access",
  "read",
  "create",
  "update",
  "delete",
  "publish",
  "review",
] as const;
export type Action = (typeof ACTIONS)[number];

export const SUBJECTS = [
  "Admin",
  "Page",
  "Post",
  "Term",
  "NavigationItem",
  "RegistrationRequest",
  "Registration",
  "Payment",
  "ClassifiedAd",
  "Comment",
  "Conversation",
  "User",
  "Event",
  "OnlineDetails",
  "AttendanceHistory",
  "EventSeries",
  "EventCategory",
  "ClassifiedCategory",
  "Coupon",
  "Banner",
  "Impersonation",
] as const;
export type AbilitySubject = (typeof SUBJECTS)[number];

/** The content-management subjects a content editor can act on. */
export const CONTENT_SUBJECTS = [
  "Page",
  "Post",
  "Term",
  "NavigationItem",
] as const;

// A subject is either its name (a rule or check on the whole type) or a record
// tagged with CASL's `subject()`. Each name gets its own record type, with
// arbitrary fields, so rules can put conditions on records (`{ id: 5 }`)
// without a model type per subject.
type SubjectRecord<T extends AbilitySubject = AbilitySubject> =
  T extends AbilitySubject ? ForcedSubject<T> & Record<string, unknown> : never;

/** CASL's own ability. Only this module and the React provider handle it. */
export type RawAbility = MongoAbility<[Action, AbilitySubject | SubjectRecord]>;

/**
 * What a user may do, asked one of three explicit ways. See
 * agent-docs/authorization.md.
 */
export class AppAbility {
  readonly #raw: RawAbility;

  constructor(raw: RawAbility) {
    this.#raw = raw;
  }

  /** The rules, in the form sent to the browser and rebuilt there. */
  get rules(): RawAbility["rules"] {
    return this.#raw.rules;
  }

  /**
   * Whether the user may do this to every record of the type: true only when
   * a rule applies with no conditions, and no inverted rule ("cannot")
   * overrides it first. For admin gates, list screens and anything that is
   * not about one particular record. Subjects that are places rather than
   * records ("Admin") are asked this way too.
   */
  canAll(action: Action, type: AbilitySubject): boolean {
    // Highest-priority rule first. A "cannot", even a conditional one, rules
    // out "every record"; the first plain unconditional "can" settles it.
    for (const rule of this.#raw.rulesFor(action, type)) {
      if (rule.inverted) return false;
      if (!rule.conditions || Object.keys(rule.conditions).length === 0) {
        return true;
      }
    }
    return false;
  }

  /** Whether the user may do this to this particular record. */
  canOne(action: Action, type: AbilitySubject, record: object): boolean {
    // `subject()` tags the object it is given, so hand it a copy.
    return this.#raw.can(action, subject(type, { ...record }));
  }

  /**
   * Whether the user may do this to at least one record of the type, which is
   * what CASL's bare `can` means. Rare: for deciding whether to offer a link
   * or a screen, never for deciding access to anything.
   */
  canAny(action: Action, type: AbilitySubject): boolean {
    return this.#raw.can(action, type);
  }
}

/** Rebuilds an ability from rules, as the browser does with the payload's. */
export function abilityFromRules(rules: RawAbility["rules"]): AppAbility {
  return new AppAbility(createMongoAbility<RawAbility>(rules));
}

/** `base` plus the rules `define` adds. For abilities built on top of the request's. */
export function extendAbility(
  base: AppAbility,
  define: (builder: ReturnType<typeof createAbilityBuilder>) => void,
): AppAbility {
  const builder = createAbilityBuilder();
  define(builder);
  return abilityFromRules([...base.rules, ...builder.build().rules]);
}

/** CASL's rule builder, producing an `AppAbility`. */
export function createAbilityBuilder() {
  const { can, cannot, build } = new AbilityBuilder<RawAbility>(
    createMongoAbility,
  );
  return { can, cannot, build: () => new AppAbility(build()) };
}

/** The part of a user that the role rules read. */
export type UserLike = { roles?: string[] | null };

/**
 * Builds the ability that follows from a user's roles alone.
 *
 * Rules that depend on relationships (hosting an event, a capability grant)
 * are not here yet: they need data, so they're built by the async
 * `buildAbility` in ability.server.ts.
 *
 * To give content editing to a new role, add the role here with the actions
 * it should have; routes check abilities, never roles, so nothing else
 * changes.
 */
export function defineAbilitiesFor(
  user: (UserLike & { id?: string }) | null | undefined,
): AppAbility {
  const { can, cannot, build } = createAbilityBuilder();
  const roles = user?.roles ?? [];
  const isSuperadmin = roles.includes("superadmin");
  const isSeriesAdmin =
    isSuperadmin || roles.includes("showcase_request_admin");
  const isBannerAdmin = isSuperadmin || roles.includes("banner_admin");

  // Entering /admin at all. Each section behind it still checks its own
  // subject, so this only decides whether the shell opens.
  if (isSeriesAdmin || isBannerAdmin) {
    can("access", "Admin");
  }

  if (isSuperadmin) {
    // Editing anyone's classified ad (#208). Managing one's status and
    // renewal stays with the poster, below.
    can("update", "ClassifiedAd");
    can("manage", [
      ...CONTENT_SUBJECTS,
      "Comment",
      "User",
      "EventCategory",
      "ClassifiedCategory",
      "Coupon",
    ]);
  }
  if (isSuperadmin) {
    // Viewing the site as another member (#654): `create` an Impersonation
    // of that member. It is its own subject, not an action on User, because
    // `manage User` would otherwise include it for any role later given that.
    // The record is `{ targetUserId, targetRoles }`. Not yourself, and not
    // another superadmin, which also means an impersonated session can
    // never start another one.
    can("create", "Impersonation");
    if (user?.id) {
      cannot("create", "Impersonation", { targetUserId: user.id });
    }
    cannot("create", "Impersonation", { targetRoles: "superadmin" });
  }
  if (isSeriesAdmin) {
    // Every series and event, and review of every registration request. The
    // narrower rules for hosts and capability grants are built per event or
    // series in app/lib/events/eventAbility.server.ts.
    can("manage", ["EventSeries", "Event"]);
    can("review", "RegistrationRequest");
    // The join links of every event, and every member's attendance history.
    can("read", ["OnlineDetails", "AttendanceHistory"]);
    // Cancelling anyone's registration.
    can("delete", "Registration");
  }
  if (isBannerAdmin) {
    can("manage", "Banner");
  }

  // What anyone signed in may do with their own things. Each rule is limited
  // to rows whose `userId` is theirs, so it answers `canOne` for their own
  // and false for `canAll` (and for anyone else's). The record you check is
  // the row you loaded, or `{ userId }` where the owner is one join away.
  if (user?.id) {
    const { id: userId } = user;
    can(["update", "delete"], "Registration", { userId });
    can(["update", "delete"], "RegistrationRequest", { userId });
    can("read", "Payment", { userId });
    // The poster does everything with their own ad: edit it, mark it
    // fulfilled, renew it. An admin may only edit it (`update`, above), so
    // those are asked as `manage`.
    can("manage", "ClassifiedAd", { posterId: userId });
    // Seeing their own profile whatever its visibility setting says. A
    // superadmin gets the same for everyone's from `manage User`.
    can("read", "User", { id: userId });
    // A conversation is its participants'. The record to check carries
    // `participantUserIds`, and CASL matches it when the list contains them:
    // `read` to see the thread and mark it read, `update` to reply in it.
    can(["read", "update"], "Conversation", { participantUserIds: userId });
  }

  return build();
}
