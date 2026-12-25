# Authorization (CASL)

Every permission check goes through a [CASL](https://casl.js.org) **ability**: "can this user do `action` to `subject`?". Routes, loaders, actions and components ask the ability; they never look at role names. Giving a new kind of user a permission is then one rule in one file.

## Say which question you are asking

`AppAbility` has no `can`. CASL's bare `can("manage", "EventSeries")` means "at least one record", which is easy to read as "may manage series". Every check names its question instead:

| Question                                         | Call                                      | True when                                                                          |
| ------------------------------------------------ | ----------------------------------------- | ---------------------------------------------------------------------------------- |
| May they do this to **every** record of the type | `ability.canAll("manage", "EventSeries")` | a rule applies with no conditions, and no "cannot" rule overrides it               |
| May they do this to **this** record              | `ability.canOne("update", "Post", post)`  | the rules allow it for that record's fields                                        |
| May they do this to **at least one** record      | `ability.canAny("read", "Event")`         | any rule applies, whatever its conditions (rare: only for whether to offer a link) |

Admin gates, list and create screens, and "places" such as `Admin` are `canAll`. Checks on a record you have loaded are `canOne`. A host whose rule is limited to one series answers `canOne` for that series and **false** for `canAll`, so they can't be mistaken for a site admin.

> **Never check roles outside `abilities.ts`.** `roles.includes(...)`, `user.roles.some(...)` and the like are an error from the `authorization/no-role-checks` lint rule (`lint/authorization-plugin.js`, an oxlint JS plugin; tests are exempt, since fixtures are built from roles). The old `can*` helpers in `app/lib/permissions.ts` (`canManageBanners`, …) and `requirePermissionMiddleware(predicate)` are gone: a role is turned into rules once, in `defineAbilitiesFor`, and everything else asks the ability. If a list of role names is data rather than a permission (the roles an admin submits on the user form), give it a name that says so, like `submittedRoles`.

## Where things are

|                                         |                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app/lib/abilities.ts`                  | The vocabulary (`ACTIONS`, `SUBJECTS`), the `AppAbility` class (`canAll`, `canOne`, `canAny`, `rules`) and `defineAbilitiesFor(user)`, the rules that follow from roles. **Pure and client-safe**: no database or server imports.                                                                                                                                                                                                                   |
| `app/lib/ability.server.ts`             | `buildAbility(user)` (async), `getAbility(context)` (one per request, memoized), `assertCanAll(ability, action, type)` and `assertCanOne(ability, action, type, record)`.                                                                                                                                                                                                                                                                           |
| `app/lib/auth-middleware.ts`            | `requireCanAllMiddleware(action, type)`, for route and layout gates.                                                                                                                                                                                                                                                                                                                                                                                |
| `app/lib/events/eventAbility.server.ts` | Abilities for **one event or series**: `getEventAbility(context, eventId)` and `getSeriesAbility(context, seriesId)` (memoized per request), `buildEventAbility(user, eventId, dbOrTx)` and `buildSeriesAbility(...)` (for code inside a transaction), `assertCanReviewRequest(user, requestId)`, and the reviewer lists `getEventReviewers` / `getNotifiableEventReviewers`. Hosting, capability grants and `hostReviewDefault` are resolved here. |
| `app/components/auth/AppAbility.tsx`    | `AppAbilityProvider` (mounted in `root.tsx`), `<CanAll>`, `<CanOne>`, `useAppAbility()`.                                                                                                                                                                                                                                                                                                                                                            |
| `app/lib/current-user-response.ts`      | Builds the current-user payload, including the ability's serialized rules.                                                                                                                                                                                                                                                                                                                                                                          |

## Using it

**Gate a route or a whole layout** with middleware (it redirects an anonymous user to `/login` and answers 403 otherwise):

```ts
export const middleware = [requireCanAllMiddleware("manage", "Banner")];
```

**Check inside a loader or action.** Always `await getAbility(context)`. The `assert` forms throw a 403 `Response`:

```ts
const ability = await getAbility(context);
assertCanAll(ability, "manage", "EventSeries"); // every series
assertCanOne(ability, "update", "Post", post); // this post
```

**Check one event or series** (hosts and grants live here, not in the request ability). A host answers `canOne` for their event and `false` for `canAll`:

```ts
const ability = await getEventAbility(context, eventId);
assertCanOne(ability, "manage", "Event", { id: eventId });
ability.canOne("review", "RegistrationRequest", { eventId }); // may review its applications
```

Inside a transaction, use `buildEventAbility(user, eventId, tx)` instead; it doesn't memoize.

**Show or hide UI.** The provider is empty until the current user is known, so gated UI is hidden rather than flashed and removed:

```tsx
<CanAll action="update" type="Page">
  <EditButton />
</CanAll>;
<CanOne action="update" type="Post" record={post}>
  <EditButton />
</CanOne>;
// or
const canEditPages = useAppAbility().canAll("update", "Page");
```

A client-side check is only for what to _show_. The server rechecks every action.

**Add an action or subject** by adding it to `ACTIONS` / `SUBJECTS` in `abilities.ts`. The wire schema (`AbilityRulesSchema`) is built from the same lists, so the two can't drift.

**Give a role a permission** in `defineAbilitiesFor`:

```ts
if (roles.includes("content_editor")) {
  can(["read", "create", "update"], ["Page", "Post"]);
}
```

A rule can carry conditions, e.g. `can("update", "Post", { authorUserId: user.id })` (`can` here is the one `createAbilityBuilder()` returns, not an ability's). It then answers `canOne` for that user's posts and not `canAll`.

## Things that belong to the user (ownership)

"Is this mine?" is an ability rule too, never a `row.userId !== userId` comparison. `defineAbilitiesFor` gives every signed-in user rules limited to their own rows (`can("delete", "Registration", { userId })`), so they answer `canOne` for the user's own and `false` for `canAll` and for anyone else's:

```ts
const reg = await db.query.registrations.findFirst(...);
if (!reg || !ability.canOne("delete", "Registration", reg)) {
  return { error: "Not authorized" };
}
```

- **Lib functions take the `ability`, not a `userId`.** The route passes `await getAbility(context)`; an organizer acting on a member's behalf passes `await getEventAbility(context, eventId)`, whose rules let them cancel that event's registrations. Don't pass the owner's id to get past a check.
- **Membership, not a column** (a conversation's participants): the record you check carries the list, `{ participantUserIds }`, and the rule `{ participantUserIds: userId }` matches when the list contains the user. Load the participants once and use them for both the check and the viewer's own row.
- **Identity is not permission.** "This is my own page" (`isSelf` in `members/detail.tsx`) and "you can't remove your own superadmin role" (`admin/user-detail.tsx`) compare ids on purpose: a user admin must not be treated as the person whose page it is, and the lock-out guard is about who is acting, not what they may do. Don't turn them into ability checks.
- **Not everything about "mine" is permission.** "You can't report your own comment" and "you can't respond to your own ad" are business rules about interacting with yourself, so they stay as plain comparisons.
- **When the owner is one join away** (a payment's registration), check `{ userId: row.registration.userId }`.
- The subjects so far: `Registration` (`update` for editing or paying, `delete` for cancelling or withdrawing), `RegistrationRequest` (`update` for editing your own application or setting up its card, `delete` for withdrawing, `review` for reviewers), `Payment` (`read`), `ClassifiedAd` (the poster gets `manage`, a superadmin `update`, so an admin can edit an ad but not mark it fulfilled or renew it), `Conversation` (`read` to see and mark read, `update` to reply), `Comment` (`manage`, for moderators). `User` (`read` on your own record: it lets you see your own profile whatever its visibility setting says, and a user admin sees everyone's through `manage`).

## Viewing as a member (#654)

`create` `Impersonation` is a superadmin's ability to start a session as a member, with a record of `{ targetUserId, targetRoles }`: it is refused for yourself and for another superadmin, so ask it with `canOne`, never `canAny`, when you know the target (`<CanOne action="create" type="Impersonation" record={{ targetUserId, targetRoles }}>`). It is a subject of its own, not an action on `User`, so giving a role `manage User` can never include it.

While a session is an impersonation (`session.impersonatedBy` is set; read it with `impersonatedByOf` from `~/lib/impersonation`), `readOnlyWhileImpersonatingMiddleware` refuses every request that isn't a GET, HEAD or OPTIONS, apart from stopping and signing out. A loader that writes on GET (as the conversation page did, marking messages read) must skip the write itself. A new loader that writes on GET needs the same check.

## How the browser gets its ability

The server builds the ability, and `GET /api/current-user` (and the home loader) send its `rules` as `abilityRules`. The client rebuilds the same ability from them, rather than recomputing from role names, because rules that depend on relationships (hosting an event, a capability grant) can't be derived from roles. `AppAbilityProvider` keeps one ability instance and calls `update()` when the user changes, so consumers re-render without remounting.

## Why `getAbility` is async

Today the request-wide ability depends only on roles. Rules that depend on data (hosting an event, a capability grant) are built per resource, on demand, not preloaded into it; the design is in `decisions.md` ("Event and series abilities"). Every call site already `await`s, so that doesn't touch them.

## Testing

Pure rules: build with `defineAbilitiesFor({ roles: [...] })` and assert `canAll(...)` and friends (`test/lib/abilities.test.ts`). Middleware: `test/lib/auth-middleware.test.ts`. Components: render inside `AppAbilityProvider` with a stubbed `/api/current-user` (`test/components/auth/AppAbility.component.test.tsx`).
