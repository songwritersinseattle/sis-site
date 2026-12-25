#!/usr/bin/env yarn run tsx
/**
 * Finds the next issue to work on from the Kanban project board.
 *
 *   yarn tsx scripts/next-ready-issue.ts             # print the next issue
 *   yarn tsx scripts/next-ready-issue.ts --promote   # also move newly
 *                                                      unblocked Backlog items to Ready
 *
 * Selection, in order:
 *   1. Open milestones, sorted by the number in the title ("CMS 2",
 *      "Milestone 2.5") — not GitHub's milestone number, which only reflects
 *      creation order.
 *   2. Skipped: closed issues, issues in a closed or unnumbered milestone,
 *      and tracking parents (issues with sub-issues, which are closed by hand
 *      once their children are done).
 *
 *      An issue with NO milestone is picked in two cases. If an open issue
 *      in a milestone is blocked by it (directly, or through other
 *      unmilestoned issues), it is work that milestone needs, so it ranks
 *      with that milestone and branches from that milestone's integration
 *      branch. Otherwise it ranks after every milestone, as the fallback
 *      when no milestoned issue is startable, and branches from main. These
 *      fallbacks stay in Backlog: --promote only moves pulled-in ones.
 *   3. Startable: Status Ready, or Backlog, and every direct blocker
 *      resolved. A blocker is resolved when it's closed OR its Status on the
 *      board is Done — PRs merge into a milestone integration branch, so
 *      `Closes #X` doesn't fire (and the blocker stays open) until that
 *      branch reaches main. A blocked issue is never picked, even one that
 *      someone set to Ready by hand.
 *   4. Ties go to the item's position on the board; fallbacks are ordered by
 *      it too.
 *
 * There is no dependency solver here: every edge is an explicit "blocked by"
 * on the issue, and a blocked issue's blockers are themselves unfinished, so
 * checking direct blockers is enough.
 *
 * Exits 0 and prints the issue when there is one; exits 1 when nothing is
 * startable. Needs `gh` authenticated with the `project` scope.
 */
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { z } from "zod";

const OWNER = "songwritersinseattle";
const PROJECT_NUMBER = 2;

export type BoardItem = {
  /** The project item's node id (needed to change its Status). */
  itemId: string;
  /** "owner/name" of the repository the issue lives in. */
  repo: string;
  number: number;
  title: string;
  url: string;
  state: "OPEN" | "CLOSED";
  /** The Status field's value, or null when it has none. */
  status: string | null;
  milestone: { title: string; state: "OPEN" | "CLOSED" } | null;
  blockedBy: { repo: string; number: number; state: "OPEN" | "CLOSED" }[];
  subIssueCount: number;
};

export type Selection = {
  /** The next issue to work on, if any item is startable. */
  next?: BoardItem;
  /**
   * Whose integration branch `next` belongs on: its own milestone's, or the
   * milestone of the issue it blocks when it has none. Undefined for an
   * unmilestoned fallback, which branches from main.
   */
  nextMilestone?: string;
  /** For an unmilestoned `next` that was pulled in: the issues it blocks. */
  nextBlocks?: number[];
  /** Backlog items that are startable and should move to Ready. */
  promote: BoardItem[];
  /** Open work that is only waiting on unresolved blockers. */
  waiting: { item: BoardItem; unresolved: string[] }[];
};

const MILESTONE_NUMBER = /^([A-Za-z]+)\s+(\d+(?:\.\d+)?)/;

/** The number in a milestone title ("CMS 2" → 2, "Milestone 7.5" → 7.5). */
export function milestoneNumber(title: string): number | undefined {
  const match = MILESTONE_NUMBER.exec(title);
  return match ? Number(match[2]) : undefined;
}

/** The integration branch for a milestone ("CMS 1: ..." → "cms-1"). */
export function integrationBranchName(milestoneTitle: string): string {
  const match = MILESTONE_NUMBER.exec(milestoneTitle);
  if (!match) {
    throw new Error(`Milestone title has no number: ${milestoneTitle}`);
  }
  return `${match[1].toLowerCase()}-${match[2]}`;
}

function issueKey(issue: { repo: string; number: number }): string {
  return `${issue.repo}#${issue.number}`;
}

/**
 * Picks the next issue from the board's items. `items` must be in board
 * order — the position on the board is the tiebreak.
 */
export function pickNextIssue(items: BoardItem[]): Selection {
  const statusByIssue = new Map(
    items.map((item) => [issueKey(item), item.status]),
  );
  const isResolved = (blocker: BoardItem["blockedBy"][number]) =>
    blocker.state === "CLOSED" ||
    statusByIssue.get(issueKey(blocker)) === "Done";

  // blocker → the open, unfinished issues it blocks
  const dependents = new Map<string, BoardItem[]>();
  for (const dependent of items) {
    if (dependent.state !== "OPEN" || dependent.status === "Done") continue;
    if (dependent.subIssueCount > 0) continue;
    for (const blocker of dependent.blockedBy) {
      const list = dependents.get(issueKey(blocker)) ?? [];
      list.push(dependent);
      dependents.set(issueKey(blocker), list);
    }
  }

  /**
   * The earliest open milestone that needs this issue done: the milestone of
   * something it blocks, looking through other unmilestoned issues.
   */
  function pulledInBy(
    item: BoardItem,
    seen = new Set<string>(),
  ): { milestone: number; title: string; blocks: number[] } | undefined {
    seen.add(issueKey(item));
    let best: ReturnType<typeof pulledInBy>;
    for (const dependent of dependents.get(issueKey(item)) ?? []) {
      if (seen.has(issueKey(dependent))) continue;
      let found: ReturnType<typeof pulledInBy>;
      if (dependent.milestone === null) {
        found = pulledInBy(dependent, seen);
      } else if (dependent.milestone.state === "OPEN") {
        const number = milestoneNumber(dependent.milestone.title);
        if (number !== undefined) {
          found = {
            milestone: number,
            title: dependent.milestone.title,
            blocks: [dependent.number],
          };
        }
      }
      if (!found) continue;
      if (!best || found.milestone < best.milestone) best = found;
      else if (found.milestone === best.milestone) {
        best.blocks.push(...found.blocks);
      }
    }
    return best;
  }

  const candidates: {
    item: BoardItem;
    milestone: number;
    position: number;
    milestoneTitle?: string;
    blocks?: number[];
  }[] = [];
  const promote: BoardItem[] = [];
  const waiting: Selection["waiting"] = [];

  items.forEach((item, position) => {
    if (item.state !== "OPEN") return;
    if (item.subIssueCount > 0) return;
    if (item.status !== "Ready" && item.status !== "Backlog") return;

    // A milestoned issue ranks with its milestone. An unmilestoned one ranks
    // with the milestone that needs it, or after all of them.
    let milestone: number;
    let milestoneTitle: string | undefined;
    let blocks: number[] | undefined;
    let pulledIn = false;
    if (item.milestone) {
      if (item.milestone.state !== "OPEN") return;
      const number = milestoneNumber(item.milestone.title);
      if (number === undefined) return;
      milestone = number;
      milestoneTitle = item.milestone.title;
    } else {
      const pulled = pulledInBy(item);
      pulledIn = pulled !== undefined;
      milestone = pulled?.milestone ?? Number.POSITIVE_INFINITY;
      milestoneTitle = pulled?.title;
      blocks = pulled?.blocks;
    }

    const unresolved = item.blockedBy.filter((b) => !isResolved(b));
    if (unresolved.length > 0) {
      waiting.push({ item, unresolved: unresolved.map(issueKey) });
      return;
    }

    candidates.push({ item, milestone, position, milestoneTitle, blocks });
    // Unmilestoned fallbacks are parked work: leave them in Backlog.
    if (item.status === "Backlog" && (item.milestone || pulledIn)) {
      promote.push(item);
    }
  });

  candidates.sort(
    (a, b) => a.milestone - b.milestone || a.position - b.position,
  );
  const picked = candidates[0];
  return {
    next: picked?.item,
    nextMilestone: picked?.milestoneTitle,
    nextBlocks: picked?.blocks,
    promote,
    waiting,
  };
}

// --- Fetching the board -----------------------------------------------------

const State = z.enum(["OPEN", "CLOSED"]);

const IssueContent = z.object({
  __typename: z.literal("Issue"),
  number: z.number(),
  title: z.string(),
  url: z.string(),
  state: State,
  repository: z.object({ nameWithOwner: z.string() }),
  milestone: z.object({ title: z.string(), state: State }).nullable(),
  subIssuesSummary: z.object({ total: z.number() }),
  blockedBy: z.object({
    nodes: z.array(
      z.object({
        number: z.number(),
        state: State,
        repository: z.object({ nameWithOwner: z.string() }),
      }),
    ),
  }),
});

const BoardResponse = z.object({
  data: z.object({
    organization: z.object({
      projectV2: z.object({
        id: z.string(),
        field: z.object({
          id: z.string(),
          options: z.array(z.object({ id: z.string(), name: z.string() })),
        }),
        items: z.object({
          pageInfo: z.object({
            hasNextPage: z.boolean(),
            endCursor: z.string().nullable(),
          }),
          nodes: z.array(
            z.object({
              id: z.string(),
              status: z.object({ name: z.string() }).nullable(),
              // Pull requests and draft issues are other typenames; they have
              // no milestone or blockers worth reading.
              content: z.union([
                IssueContent,
                z.object({ __typename: z.string() }),
                z.null(),
              ]),
            }),
          ),
        }),
      }),
    }),
  }),
});

const BOARD_QUERY = `
  query($owner: String!, $number: Int!, $cursor: String) {
    organization(login: $owner) {
      projectV2(number: $number) {
        id
        field(name: "Status") {
          ... on ProjectV2SingleSelectField { id options { id name } }
        }
        items(first: 100, after: $cursor) {
          pageInfo { hasNextPage endCursor }
          nodes {
            id
            status: fieldValueByName(name: "Status") {
              ... on ProjectV2ItemFieldSingleSelectValue { name }
            }
            content {
              __typename
              ... on Issue {
                number title url state
                repository { nameWithOwner }
                milestone { title state }
                subIssuesSummary { total }
                blockedBy(first: 50) {
                  nodes { number state repository { nameWithOwner } }
                }
              }
            }
          }
        }
      }
    }
  }
`;

function gh(args: string[]): string {
  return execFileSync("gh", args, { encoding: "utf8" });
}

export type Board = {
  projectId: string;
  statusFieldId: string;
  statusOptions: Map<string, string>;
  /** In board order. */
  items: BoardItem[];
};

export function fetchBoard(): Board {
  const items: BoardItem[] = [];
  let cursor: string | null = null;
  let projectId = "";
  let statusFieldId = "";
  let statusOptions = new Map<string, string>();

  for (;;) {
    const args = [
      "api",
      "graphql",
      "-f",
      `query=${BOARD_QUERY}`,
      "-f",
      `owner=${OWNER}`,
      "-F",
      `number=${PROJECT_NUMBER}`,
    ];
    if (cursor) args.push("-f", `cursor=${cursor}`);

    const { data } = BoardResponse.parse(JSON.parse(gh(args)));
    const project = data.organization.projectV2;
    projectId = project.id;
    statusFieldId = project.field.id;
    statusOptions = new Map(project.field.options.map((o) => [o.name, o.id]));

    for (const node of project.items.nodes) {
      const content = node.content;
      if (!content || content.__typename !== "Issue") continue;
      const issue = content as z.infer<typeof IssueContent>;
      items.push({
        itemId: node.id,
        repo: issue.repository.nameWithOwner,
        number: issue.number,
        title: issue.title,
        url: issue.url,
        state: issue.state,
        status: node.status?.name ?? null,
        milestone: issue.milestone,
        subIssueCount: issue.subIssuesSummary.total,
        blockedBy: issue.blockedBy.nodes.map((blocker) => ({
          repo: blocker.repository.nameWithOwner,
          number: blocker.number,
          state: blocker.state,
        })),
      });
    }

    if (!project.items.pageInfo.hasNextPage) break;
    cursor = project.items.pageInfo.endCursor;
  }

  return { projectId, statusFieldId, statusOptions, items };
}

export function setStatus(board: Board, item: BoardItem, status: string) {
  const optionId = board.statusOptions.get(status);
  if (!optionId) throw new Error(`The board has no "${status}" status`);
  gh([
    "project",
    "item-edit",
    "--project-id",
    board.projectId,
    "--id",
    item.itemId,
    "--field-id",
    board.statusFieldId,
    "--single-select-option-id",
    optionId,
  ]);
}

// --- CLI --------------------------------------------------------------------

function describeIssue(item: BoardItem): string {
  return `#${item.number} — ${item.title}`;
}

function main(argv: string[]): number {
  const board = fetchBoard();
  const selection = pickNextIssue(board.items);

  if (argv.includes("--promote")) {
    for (const item of selection.promote) {
      setStatus(board, item, "Ready");
      console.error(`Promoted to Ready: ${describeIssue(item)}`);
    }
  } else if (selection.promote.length > 0) {
    console.error(
      `Unblocked but still Backlog (re-run with --promote to move them to Ready): ${selection.promote
        .map((item) => `#${item.number}`)
        .join(", ")}`,
    );
  }

  const { next } = selection;
  if (!next) {
    console.error("Nothing is startable on the board.");
    for (const { item, unresolved } of selection.waiting) {
      console.error(
        `  waiting: ${describeIssue(item)} (blocked by ${unresolved.join(", ")})`,
      );
    }
    return 1;
  }

  const { nextMilestone, nextBlocks } = selection;
  console.log(`Milestone: ${nextMilestone ?? "none"}`);
  console.log(
    `Branch: ${nextMilestone ? integrationBranchName(nextMilestone) : "main"}`,
  );
  if (nextBlocks && !next.milestone) {
    console.log(
      `Needed by: ${nextBlocks.map((n) => `#${n}`).join(", ")} (no milestone of its own)`,
    );
  }
  console.log(`Issue: ${describeIssue(next)}`);
  console.log(`URL: ${next.url}`);
  // `next` still carries the status read before --promote moved it.
  const promoted =
    argv.includes("--promote") && selection.promote.includes(next);
  console.log(`Status: ${promoted ? "Ready" : next.status}`);
  return 0;
}

// Only run when invoked directly, so tests can import the pure functions.
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.exitCode = main(process.argv.slice(2));
}
