# Songwriters in Seattle – Claude Code Notes

<!-- intent-skills:start -->

## Skill Loading

Before editing files for a substantial task:

- Run `yarn dlx @tanstack/intent@latest list` from the workspace root to see available local skills.
- If a listed skill matches the task, run `yarn dlx @tanstack/intent@latest load <package>#<skill>` before changing files.
- Use the loaded `SKILL.md` guidance while making the change.
- Monorepos: when working across packages, run the skill check from the workspace root and prefer the local skill for the package being changed.
- Multiple matches: prefer the most specific local skill for the package or concern you are changing; load additional skills only when the task spans multiple packages or concerns.

<!-- intent-skills:end -->

## Package manager

This project uses **Yarn 4 with `nodeLinker: node-modules`** (traditional `node_modules/`, not PnP). Always use `yarn` to run scripts, not `npm run` — Yarn doesn't put binaries on the PATH for npm.

```sh
yarn build
yarn dev
```

`yarn typecheck` also covers `sst.config.ts`, against the types SST generates in `.sst/platform`. Run `yarn sst install` once on a fresh clone, and again after changing the `sst` version or a provider version.

The Cloudflare provider version in `sst.config.ts` should be one SST's types work with: 6.18.0 fails the type-check under SST 4.17.2, which pins 6.15.0.

We switched from PnP to node-modules because Pulumi (used by SST) does not support Yarn PnP — its subprocess module resolution bypasses PnP and fails to find packages in the PnP store.

## React Router 7

Framework mode (SSR, Vite-based, similar to Remix). Full details: `agent-docs/react-router.md`.

Key rules:

- Import and use auto-generated route types from `./+types/my-route`
- Add new routes to `app/routes.ts` **before** the catch-all `:id` route
- Use React Router's `<Form method="post">` (from `react-router`), not Radix UI's `<Form>` or plain `<form>`

## Database (Drizzle ORM)

Full details: `agent-docs/drizzle.md`.

Key rules:

- Import `db` from `~/lib/db`
- Schema: `app/lib/db/schema.ts` (app tables), `app/lib/db/authSchema.ts` (auth tables)
- Column names are camelCase in TypeScript; Drizzle maps to snake_case automatically
- Migrations: `yarn drizzle-kit generate` then `yarn drizzle-kit migrate`
- Avoid `onConflictDoNothing()`/`onConflictDoUpdate()` as a way to paper over a write that shouldn't happen (e.g. a duplicate submission). Prefer letting the DB constraint throw and surface as a user-visible error, over silently no-op'ing or overwriting — a silent failure just means the user (and you) never finds out something went wrong.

## Forms

Use the Zod + TanStack Form pattern for validated forms. Full details: `agent-docs/forms.md`.

## Components

Check `app/components/` before creating anything new (both flat files `Foo.tsx` and subdirectories `Foo/index.tsx`). Reusable components documented in `agent-docs/ui-components.md`.

**Placement convention:** `app/components/` is for components with 2+ importers, or generic/reusable UI (buttons, dialogs, form field wrappers). A component used by exactly one route co-locates beside that route instead (e.g. `app/routes/admin/showcases/events/components/`), the same way `app/routes/admin/event-categories/components/` already does. This is a migrate-as-touched convention, not a mandate to move existing single-route fragments today — no big-bang move. `RsvpButton` and `PendingApplicationPanel` are exceptions: they're currently single-route but stay in `app/components/` because Milestone 2 of the Meetup migration is expected to add a second consumer.

## Testing

Run with `yarn test`. Full details: `agent-docs/testing.md`.

## Environment variables

Declared in `app/lib/envManifest.ts` and validated by `app/lib/env.ts`. Full details (incl. SST Secrets setup): `agent-docs/environment-variables.md`.

## Agent docs

Extended documentation for patterns used in this project:

- [`agent-docs/react-router.md`](agent-docs/react-router.md) — React Router 7: type-safe routes, registration, prerendering, forms
- [`agent-docs/authorization.md`](agent-docs/authorization.md) — CASL abilities: gating routes, checking in loaders/actions, `canAll`/`canOne`/`canAny`, `<CanAll>`, adding a subject or giving a role a permission; use this for every new permission check
- [`agent-docs/cms.md`](agent-docs/cms.md) — Pages, posts, terms and navigation as database rows: where each lives, markdown bodies, revisions
- [`agent-docs/drizzle.md`](agent-docs/drizzle.md) — Drizzle ORM: client, schema files, casing, migrations
- [`agent-docs/forms.md`](agent-docs/forms.md) — Zod + TanStack Form pattern (drizzle-zod schema, server validation, bound components)
- [`agent-docs/testing.md`](agent-docs/testing.md) — Vitest: unit tests for loaders/actions, component tests, caveats
- [`agent-docs/sweeps.md`](agent-docs/sweeps.md) — Scheduled work (cron): `defineSweep` handlers and the `sweeps` list in `sst.config.ts`; use this for any new timer-driven job
- [`agent-docs/attachments.md`](agent-docs/attachments.md) — File uploads: blobs + attachments, direct uploads, per-record limits; use this for any new upload
- [`agent-docs/environment-variables.md`](agent-docs/environment-variables.md) — Env var validation and SST Secrets setup
- [`agent-docs/ui-components.md`](agent-docs/ui-components.md) — Reusable UI components: Box, Button, Forms, Spinner, Typography
- [`agent-docs/decisions.md`](agent-docs/decisions.md) — Settled architecture decisions and rejected alternatives; check before changing something that looks like a mistake

## Issue tracking (Kanban board)

Work is tracked as GitHub Issues in this repo, on the org-level [Project "Kanban"](https://github.com/orgs/songwritersinseattle/projects/2) (project number `2`, owner `songwritersinseattle`; new issues are added automatically). Use the `kanban` skill to pick and work the next issue. The earlier Meetup migration (complete) lives on [Project "Meetup Migration"](https://github.com/orgs/songwritersinseattle/projects/1).

- **Milestones** are shippable increments with an integration branch each (`CMS 1: …` → `cms-1`). **Sub-issues** group an issue that decomposes (a parent with sub-issues is a tracking issue, closed by hand). **Blocked-by** is the only source of ordering between issues.

When doing work that corresponds to an issue, keep GitHub in sync automatically rather than waiting to be asked:

- Update the issue's Project `Status` field (Backlog/Ready/In Progress/In Review/Done) as work starts/progresses/finishes. Look up item/field/option IDs with `gh project item-list 2 --owner songwritersinseattle --format json` and `gh project field-list 2 --owner songwritersinseattle --format json`, then set the value with `gh project item-edit` (or the `updateProjectV2ItemFieldValue` GraphQL mutation).
- Reference the issue number in commit messages and PR descriptions (e.g. `Closes #47`). GitHub only auto-closes issues when a PR merges into the default branch, so a PR into a milestone integration branch won't close it: set the issue's Status to Done once the PR merges and the project's Sync Issue Status closes it (dependents are unblocked by Done). Close a tracking parent by hand once all its children are Done.
- If work surfaces that isn't covered by an existing issue, create one under the right Milestone with the right label (`gh issue create --milestone ... --label ...`); auto-add puts it on the board.

## Commits

Keep unrelated changes in separate commits.
