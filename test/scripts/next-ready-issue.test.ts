import { describe, it, expect } from "vitest";
import {
  integrationBranchName,
  milestoneNumber,
  pickNextIssue,
  type BoardItem,
} from "../../scripts/next-ready-issue";

const REPO = "songwritersinseattle/sis-site";

let nextNumber = 1;

function item(overrides: Partial<BoardItem> = {}): BoardItem {
  const number = nextNumber++;
  return {
    itemId: `PVTI_${number}`,
    repo: REPO,
    number,
    title: `Issue ${number}`,
    url: `https://github.com/${REPO}/issues/${number}`,
    state: "OPEN",
    status: "Ready",
    milestone: { title: "CMS 1: Authorization", state: "OPEN" },
    blockedBy: [],
    subIssueCount: 0,
    ...overrides,
  };
}

function blockedBy(issue: BoardItem, state: "OPEN" | "CLOSED" = "OPEN") {
  return { repo: issue.repo, number: issue.number, state };
}

function pickedNumbers(items: BoardItem[]) {
  return pickNextIssue(items).next?.number;
}

describe("milestoneNumber", () => {
  it("reads the number from the title", () => {
    expect(milestoneNumber("CMS 2: Content in the database")).toBe(2);
    expect(milestoneNumber("Milestone 7.5 — Events calendar")).toBe(7.5);
    expect(milestoneNumber("Milestone 8 - Attendance Tracking")).toBe(8);
  });

  it("is undefined for a title with no number", () => {
    expect(milestoneNumber("Someday")).toBeUndefined();
  });
});

describe("integrationBranchName", () => {
  it("derives the branch from the title's prefix and number", () => {
    expect(integrationBranchName("CMS 1: Authorization with CASL")).toBe(
      "cms-1",
    );
    expect(integrationBranchName("Milestone 2.5 - Something")).toBe(
      "milestone-2.5",
    );
  });

  it("throws for a title with no number", () => {
    expect(() => integrationBranchName("Someday")).toThrow(/no number/);
  });
});

describe("pickNextIssue ordering", () => {
  it("takes the earliest board position within a milestone", () => {
    const first = item();
    const second = item();
    expect(pickedNumbers([first, second])).toBe(first.number);
  });

  it("orders milestones by the number in the title, not board position", () => {
    const later = item({ milestone: { title: "CMS 2: Later", state: "OPEN" } });
    const earlier = item({
      milestone: { title: "CMS 1: Earlier", state: "OPEN" },
    });
    expect(pickedNumbers([later, earlier])).toBe(earlier.number);
  });

  it("compares milestone numbers numerically, including decimals", () => {
    const ten = item({ milestone: { title: "CMS 10: Ten", state: "OPEN" } });
    const two = item({ milestone: { title: "CMS 2: Two", state: "OPEN" } });
    const twoFive = item({
      milestone: { title: "Milestone 2.5 - Between", state: "OPEN" },
    });
    expect(pickedNumbers([ten, twoFive, two])).toBe(two.number);
    expect(pickedNumbers([ten, twoFive])).toBe(twoFive.number);
  });

  it("returns nothing for an empty board", () => {
    expect(pickNextIssue([])).toEqual({
      next: undefined,
      promote: [],
      waiting: [],
    });
  });
});

describe("pickNextIssue skips", () => {
  it("closed issues", () => {
    const closed = item({ state: "CLOSED" });
    const open = item();
    expect(pickedNumbers([closed, open])).toBe(open.number);
  });

  it("issues in a closed milestone", () => {
    const closedMilestone = item({
      milestone: { title: "CMS 1: Done", state: "CLOSED" },
    });
    const open = item({ milestone: { title: "CMS 2: Open", state: "OPEN" } });
    expect(pickedNumbers([closedMilestone, open])).toBe(open.number);
  });

  it("issues whose milestone title has no number", () => {
    const unnumbered = item({ milestone: { title: "Someday", state: "OPEN" } });
    const open = item();
    expect(pickedNumbers([unnumbered, open])).toBe(open.number);
  });

  it("tracking parents, which have sub-issues", () => {
    const parent = item({ subIssueCount: 4 });
    const child = item();
    expect(pickedNumbers([parent, child])).toBe(child.number);
  });

  it.each(["In Progress", "In Review", "Done", null])(
    "items with status %s",
    (status) => {
      const taken = item({ status });
      const ready = item();
      expect(pickedNumbers([taken, ready])).toBe(ready.number);
    },
  );
});

describe("pickNextIssue and issues with no milestone", () => {
  const CMS2 = { title: "CMS 2: Later", state: "OPEN" as const };

  it("ranks an unmilestoned issue after every milestoned one", () => {
    const none = item({ milestone: null });
    const milestoned = item({ milestone: CMS2 });
    expect(pickedNumbers([none, milestoned])).toBe(milestoned.number);
  });

  it("falls back to an unmilestoned issue when no milestoned one is startable", () => {
    const first = item({ milestone: null });
    const second = item({ milestone: null });
    const blocked = item({
      milestone: CMS2,
      blockedBy: [{ repo: REPO, number: 9999, state: "OPEN" }],
    });
    const result = pickNextIssue([blocked, first, second]);
    expect(result.next).toBe(first);
    // A fallback has no milestone, so it branches from main.
    expect(result.nextMilestone).toBeUndefined();
    expect(result.nextBlocks).toBeUndefined();
  });

  it("pulls in an unmilestoned blocker ahead of unrelated work in a later milestone", () => {
    const blocker = item({ milestone: null, status: "Backlog" });
    const dependent = item({
      milestone: { title: "CMS 2: Needs it", state: "OPEN" },
      blockedBy: [blockedBy(blocker)],
    });
    const later = item({
      milestone: { title: "CMS 3: Later", state: "OPEN" },
    });
    const result = pickNextIssue([later, dependent, blocker]);

    expect(result.next).toBe(blocker);
    expect(result.nextMilestone).toBe("CMS 2: Needs it");
    expect(result.nextBlocks).toEqual([dependent.number]);
    expect(result.promote).toEqual([blocker]);
  });

  it("ranks a pulled-in issue with the milestone that needs it, then by board position", () => {
    const earlier = item({ milestone: CMS2 });
    const blocker = item({ milestone: null });
    const dependent = item({
      milestone: CMS2,
      blockedBy: [blockedBy(blocker)],
    });
    expect(pickedNumbers([earlier, blocker, dependent])).toBe(earlier.number);
    expect(pickedNumbers([blocker, earlier, dependent])).toBe(blocker.number);
  });

  it("looks through a chain of unmilestoned issues", () => {
    const deep = item({ milestone: null });
    const middle = item({ milestone: null, blockedBy: [blockedBy(deep)] });
    const dependent = item({ milestone: CMS2, blockedBy: [blockedBy(middle)] });
    const unrelated = item({ milestone: null });
    const result = pickNextIssue([unrelated, middle, deep, dependent]);
    expect(result.next).toBe(deep);
    expect(result.nextMilestone).toBe(CMS2.title);
  });

  it("uses the earliest milestone when several need it", () => {
    const blocker = item({ milestone: null });
    const late = item({
      milestone: { title: "CMS 3: Late", state: "OPEN" },
      blockedBy: [blockedBy(blocker)],
    });
    const early = item({
      milestone: CMS2,
      blockedBy: [blockedBy(blocker)],
    });
    const result = pickNextIssue([late, early, blocker]);
    expect(result.nextMilestone).toBe(CMS2.title);
    expect(result.nextBlocks).toEqual([early.number]);
  });

  it("is not pulled in by work that is finished, or by a closed milestone", () => {
    const blocker = item({ milestone: null });
    const done = item({
      milestone: CMS2,
      status: "Done",
      blockedBy: [blockedBy(blocker)],
    });
    const closedMilestone = item({
      milestone: { title: "CMS 1: Shipped", state: "CLOSED" },
      blockedBy: [blockedBy(blocker)],
    });
    const result = pickNextIssue([done, closedMilestone, blocker]);
    expect(result.next).toBe(blocker);
    expect(result.nextMilestone).toBeUndefined();
  });

  it("leaves a fallback in Backlog but still promotes a pulled-in one", () => {
    const parked = item({ milestone: null, status: "Backlog" });
    expect(pickNextIssue([parked]).promote).toEqual([]);

    const blocker = item({ milestone: null, status: "Backlog" });
    const dependent = item({
      milestone: CMS2,
      blockedBy: [blockedBy(blocker)],
    });
    expect(pickNextIssue([blocker, dependent]).promote).toEqual([blocker]);
  });

  it("still skips an unmilestoned issue that is blocked", () => {
    const open = item({ milestone: CMS2, status: "In Progress" });
    const blocked = item({ milestone: null, blockedBy: [blockedBy(open)] });
    expect(pickedNumbers([open, blocked])).toBeUndefined();
  });
});

describe("pickNextIssue blockers", () => {
  it("skips an issue with an open blocker, even when it is marked Ready", () => {
    const blocker = item({ status: "Backlog", blockedBy: [] });
    const blocked = item({ blockedBy: [blockedBy(blocker)] });
    const result = pickNextIssue([blocked, blocker]);
    expect(result.next?.number).toBe(blocker.number);
    expect(result.waiting).toEqual([
      {
        item: blocked,
        unresolved: [`${REPO}#${blocker.number}`],
      },
    ]);
  });

  it("treats a blocker with Status Done as resolved though it is still open", () => {
    // PRs merge into an integration branch, so the issue stays open until
    // that branch reaches main.
    const blocker = item({ status: "Done" });
    const dependent = item({
      status: "Backlog",
      blockedBy: [blockedBy(blocker, "OPEN")],
    });
    const result = pickNextIssue([blocker, dependent]);
    expect(result.next).toBe(dependent);
    expect(result.promote).toEqual([dependent]);
  });

  it("treats a closed blocker as resolved", () => {
    const blocker = item({ state: "CLOSED", status: "Done" });
    const dependent = item({
      blockedBy: [blockedBy(blocker, "CLOSED")],
    });
    expect(pickedNumbers([blocker, dependent])).toBe(dependent.number);
  });

  it("treats a closed blocker that is not on the board as resolved", () => {
    const dependent = item({
      blockedBy: [{ repo: REPO, number: 9999, state: "CLOSED" }],
    });
    expect(pickedNumbers([dependent])).toBe(dependent.number);
  });

  it("treats an open blocker that is not on the board as unresolved", () => {
    const dependent = item({
      blockedBy: [{ repo: REPO, number: 9999, state: "OPEN" }],
    });
    const result = pickNextIssue([dependent]);
    expect(result.next).toBeUndefined();
    expect(result.waiting[0]?.unresolved).toEqual([`${REPO}#9999`]);
  });

  it("does not confuse same-numbered issues in different repositories", () => {
    const sibling = item({
      repo: "songwritersinseattle/sis-infra",
      status: "Done",
    });
    const dependent = item({
      blockedBy: [{ repo: REPO, number: sibling.number, state: "OPEN" }],
    });
    expect(pickedNumbers([sibling, dependent])).toBeUndefined();
  });

  it("needs every blocker resolved", () => {
    const done = item({ status: "Done" });
    const open = item({ status: "In Progress" });
    const dependent = item({
      blockedBy: [blockedBy(done), blockedBy(open)],
    });
    expect(pickedNumbers([done, open, dependent])).toBeUndefined();
  });
});

describe("pickNextIssue promotion", () => {
  it("promotes unblocked Backlog items but not ones that are already Ready", () => {
    const backlog = item({ status: "Backlog" });
    const ready = item({ status: "Ready" });
    expect(pickNextIssue([backlog, ready]).promote).toEqual([backlog]);
  });

  it("does not promote blocked Backlog items", () => {
    const blocker = item({ status: "In Progress" });
    const blocked = item({
      status: "Backlog",
      blockedBy: [blockedBy(blocker)],
    });
    expect(pickNextIssue([blocker, blocked]).promote).toEqual([]);
  });

  it("does not promote a Backlog tracking parent", () => {
    const parent = item({ status: "Backlog", subIssueCount: 2 });
    expect(pickNextIssue([parent]).promote).toEqual([]);
  });
});

describe("pickNextIssue when nothing is startable", () => {
  it("returns nothing and reports what is waiting", () => {
    const inProgress = item({ status: "In Progress" });
    const blocked = item({
      status: "Backlog",
      blockedBy: [blockedBy(inProgress)],
    });
    const result = pickNextIssue([inProgress, blocked]);
    expect(result.next).toBeUndefined();
    expect(result.waiting.map((w) => w.item.number)).toEqual([blocked.number]);
  });
});
