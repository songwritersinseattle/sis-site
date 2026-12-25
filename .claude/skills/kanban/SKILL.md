---
name: kanban
description: Picks the next startable issue from the Kanban project board (milestones, then blocked-by dependencies) and works it through to a PR
---

## Context

Work for this repository is tracked as GitHub Issues on the org project "Kanban":
https://github.com/orgs/songwritersinseattle/projects/2 (project number `2`, owner `songwritersinseattle`).
New issues are added to it automatically.

- **Milestones** are shippable increments, titled like `CMS 1: Authorization with CASL`. Each has its own integration
  branch (`cms-1`), and we merge that branch to main only when the milestone is fully complete.
- **Sub-issues** group an issue that decomposes into smaller ones. A parent with sub-issues is a _tracking issue_: never
  work it directly, and close it by hand once all its children are Done.
- **Blocked by** relationships say what has to finish first. They are the only source of ordering between issues.
- **Status** is Backlog (not yet startable), Ready (startable), In Progress, In Review, or Done.

(The earlier Meetup migration was tracked on project `1`; it is complete.)

## Instructions

To find the next issue to work on, run:

```sh
yarn tsx scripts/next-ready-issue.ts --promote
```

It picks the earliest open milestone (by the number in its title), then the first issue on the board that is Ready, or
Backlog with every blocker resolved (`--promote` moves those to Ready). A blocker is resolved when it is closed **or its
Status is Done**. It never returns closed issues, tracking parents, or blocked issues. An issue with **no milestone** is
picked in two cases: when an open milestoned issue is blocked by it (it is work that milestone needs, so it ranks with
that milestone and uses its integration branch; the output says `Needed by: #N`), and, last of all, when nothing in a
milestone is startable. That fallback prints `Milestone: none` and `Branch: main`, so branch from and open the PR
against `main`; it stays in Backlog, so `--promote` leaves it alone. It prints the milestone, the integration branch
name, and the issue. It exits 1 when nothing is startable and lists what is
waiting on what; report that to the user rather than working around it.

Only fall back to querying the project by hand if the script fails or its assumptions (project number/owner) no longer
hold.

Once you've selected an issue, change its Status to "In Progress". Look up IDs with
`gh project item-list 2 --owner songwritersinseattle --format json` and
`gh project field-list 2 --owner songwritersinseattle --format json`, then use `gh project item-edit`.

Each milestone has an integration branch named by the script's `Branch:` line (for example `cms-1`). If it doesn't exist
yet, create it off the latest main. Merging to main deploys to **staging** (not production), and we want staging to
reflect a whole, finished milestone to click through rather than a half-built one. When the milestone is complete, open
a pull request from its integration branch to main, noting any new migrations it brings.

Then create a new branch off the integration branch and do whatever steps are necessary to complete the issue. Make
granular commits in accordance with this project's general guidance in CLAUDE.md.

When the work is complete and committed, open a pull request against the integration branch. The description should
include "Closes #X" for the issue, but note that GitHub only auto-closes issues when a PR merges into the _default_
branch, so this will not close the issue when it merges into an integration branch. Move the issue to "In Review" and
tell the user the PR is ready, with its URL.

### After a PR merges into the integration branch

Set the issue's Status to "Done". The Kanban project's Sync Issue Status setting closes the issue for you (verified), which
also clears GitHub's native "blocked" badge on its dependents. Check that it did. Syncing doesn't close a tracking parent,
so if this was the last open child of one, close the parent by hand.

## Cross-repo infra work (sis-infra)

Some issues are real cloud/account infrastructure work (Terraform/OpenTofu resources — AWS, GitHub org config, DNS, IAM,
third-party accounts like Stripe) that belongs in the separate `sis-infra` repo, not this one. The `infra` label alone
does **not** mean an issue belongs there — plenty of `infra`-labeled issues in this repo are just SST Secrets/env var
wiring that stays here (e.g. "Stripe account setup + secrets"). Instead, check whether the issue body explicitly
references `sis-infra` or describes provisioning a Terraform/OpenTofu resource. When it does:

- `sis-infra` is checked out as a sibling directory: `../sis-infra` relative to this repo's root. If it's missing,
  clone it from `git@github.com:songwritersinseattle/sis-infra.git` into that location.
- There is no milestone-integration-branch model there — merging to `sis-infra`'s `main` doesn't deploy this site.
  Branch directly off `sis-infra`'s `main` (pull latest first).
- Make the Terraform/OpenTofu changes, then run `tofu fmt -recursive` and `tofu validate` to check them (both are
  already allowlisted in that repo's `.claude/settings.local.json`).
- **Never run `tofu plan` against real state or `tofu apply`.** Applying is a manual step the user runs themselves
  after reviewing the plan — this provisions/changes real cloud and third-party accounts, so it always needs explicit
  human confirmation, never automated by this skill.
- Commit and open a PR against `sis-infra`'s `main` (`gh pr create --repo songwritersinseattle/sis-infra`). Reference
  the originating issue in the PR body as e.g. "Part of songwritersinseattle/sis-site#X" —
  cross-repo `Closes` keywords aren't reliable, so don't rely on them to auto-close the app-repo issue.
- Move the app-repo issue's project Status to "In Review" (not "Done") and tell the user both: the `sis-infra` PR URL,
  and that after they merge it they still need to run `tofu apply` themselves before the issue is actually complete.
  Only move the issue to "Done" once the user confirms the apply happened.
