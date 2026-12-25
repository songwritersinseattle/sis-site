// @vitest-environment happy-dom
import { vi, describe, it, expect, afterEach } from "vitest";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRoutesStub } from "react-router";
import type {
  sendRsvpConfirmation,
  sendRsvpCancellation,
} from "~/lib/events/emails.server";
import EventDetailPage from "~/routes/events/detail";
import type { EventComment } from "~/lib/events/comments.server";
import type { CommentReportSummary } from "~/lib/events/commentModeration.server";
import { eventTimes } from "~/test/events";

// ── module mocks ──────────────────────────────────────────────────────────────
// The route module's top-level imports reach into server-only code (db, env,
// email sending) that isn't safe to load in a component test — stub it out
// the same way detail.test.ts does, since createRoutesStub only replaces the
// loader/action, not the module's static imports.

vi.mock("~/lib/db", () => ({ db: {} }));
vi.mock("~/lib/form-submissions.server", () => ({}));
vi.mock("~/lib/events/emails.server", () => ({
  sendRsvpConfirmation: vi.fn<typeof sendRsvpConfirmation>(),
  sendRsvpCancellation: vi.fn<typeof sendRsvpCancellation>(),
}));

afterEach(cleanup);

const user = userEvent.setup();

// ── fixtures ──────────────────────────────────────────────────────────────────

const baseLoaderData = {
  event: {
    id: 1,
    originalDate: "2026-08-15",
    timeZone: "America/Los_Angeles",
    ...eventTimes({ date: "2026-08-15" }),
    status: "scheduled" as const,
    commentsEnabled: true,
    isPublic: true,
  },
  series: null,
  effective: {
    title: "Test Attendee Series",
    description: null as string | null,
    location: null,
  },
  hasHappened: false,
  online: {
    isOnline: false,
    details: null as { url: string | null; instructions: string | null } | null,
  },
  hosts: [] as { userId: string; name: string; image: string | null }[],
  performers: [] as {
    id: number;
    name: string;
    url: string | null;
    profile: { userId: string; image: string | null } | null;
  }[],
  googleCalendarUrl: "https://calendar.google.com/fake",
  icsUrl: "/events/1/calendar.ics",
  availability: { isFull: false, isPotentiallyFull: false },
  userId: null as string | null,
  sections: [] as unknown[],
  seriesLink: null as {
    slug: string;
    seriesName: string;
    categoryName: string;
  } | null,
  comments: [] as EventComment[],
  commentCount: 0,
  isModerator: false,
  commentReportSummaries: null as Record<number, CommentReportSummary> | null,
};

const rsvpSection = {
  kind: "rsvp" as const,
  tierId: 1,
  label: "Attendee",
  count: 2,
  capacity: null,
  userRegistration: null,
  attendees: [
    { id: "u1", name: "Ada Lovelace", image: null, profileLinkable: true },
    {
      id: "u2",
      name: "Grace Hopper",
      image: "https://example.com/grace.jpg",
      profileLinkable: false,
    },
  ],
};

const applySection = {
  kind: "apply" as const,
  tierId: 1,
  label: "Performer",
  fields: [],
  pendingRequest: null,
  confirmedRegistration: null,
  registrationOpen: true,
  price: null,
  hasPaymentMethod: false,
  isFull: false,
  isPotentiallyFull: false,
};

function renderPage(
  overrides: Partial<typeof baseLoaderData> = {},
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  action?: (...args: any[]) => unknown,
) {
  const loaderData = { ...baseLoaderData, ...overrides };
  const Stub = createRoutesStub([
    {
      path: "/events/:eventId",
      Component: EventDetailPage,
      HydrateFallback: () => null,
      loader: () => loaderData,
      ...(action && { action }),
    },
  ]);
  render(<Stub initialEntries={["/events/1"]} />);
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("events/detail — hidden event notice", () => {
  it("shows no notice for a public event", async () => {
    renderPage();

    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByText("This event is hidden.")).not.toBeInTheDocument();
  });

  it("shows a notice linking to Publish for a hidden event", async () => {
    renderPage({ event: { ...baseLoaderData.event, isPublic: false } });

    await screen.findByText("This event is hidden.");
    expect(
      screen.getByRole("link", { name: "Publish this event" }),
    ).toHaveAttribute("href", "/events/1/manage/publish");
  });
});

describe("events/detail — Who's Coming section", () => {
  it("does not render a Who's Coming section when nobody is confirmed", async () => {
    renderPage({ sections: [{ ...rsvpSection, count: 0, attendees: [] }] });

    await screen.findByText("Test Attendee Series");
    expect(screen.queryByText("Who’s Coming")).not.toBeInTheDocument();
  });

  it("lists attendee names and avatars for a logged-in viewer", async () => {
    renderPage({ userId: "u1", sections: [rsvpSection] });

    await screen.findByText("Who’s Coming");
    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();
    expect(screen.getByText("Grace Hopper")).toBeInTheDocument();
    // Ada has no image, so she falls back to an initials badge.
    expect(screen.getByText("AL")).toBeInTheDocument();
    expect(screen.getByAltText("")).toHaveAttribute(
      "src",
      "https://example.com/grace.jpg",
    );
  });

  it("shows a count and login link instead of names for a logged-out viewer", async () => {
    renderPage({ userId: null, sections: [rsvpSection] });

    await screen.findByText("Who’s Coming");
    expect(screen.getByText(/2 people are going\./)).toBeInTheDocument();
    expect(screen.queryByText("Ada Lovelace")).not.toBeInTheDocument();

    const loginLink = screen.getByRole("link", {
      name: "Log in to see who’s coming",
    });
    expect(loginLink).toHaveAttribute(
      "href",
      `/login?redirect=${encodeURIComponent("/events/1")}`,
    );
  });

  it("links attendees to their profiles unless the profile isn't viewable", async () => {
    renderPage({ userId: "u3", sections: [rsvpSection] });

    const link = await screen.findByRole("link", { name: /Ada Lovelace/ });
    expect(link).toHaveAttribute("href", "/members/u1");
    expect(screen.getByText("Grace Hopper")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Grace Hopper/ })).toBeNull();
  });

  it("uses singular phrasing for a single confirmed attendee", async () => {
    renderPage({
      userId: null,
      sections: [
        { ...rsvpSection, count: 1, attendees: [rsvpSection.attendees[0]] },
      ],
    });

    expect(await screen.findByText(/1 person is going\./)).toBeInTheDocument();
  });

  it("combines multiple tiers into a single section, labeling each attendee's tier", async () => {
    const songwriterSlotSection = {
      ...rsvpSection,
      tierId: 2,
      label: "Songwriter Slot",
      count: 1,
      attendees: [
        {
          id: "u3",
          name: "Katherine Johnson",
          image: null,
          profileLinkable: true,
        },
      ],
    };
    renderPage({
      userId: "u1",
      sections: [rsvpSection, songwriterSlotSection],
    });

    const headings = await screen.findAllByText("Who’s Coming");
    expect(headings).toHaveLength(1);

    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();
    expect(screen.getByText("Grace Hopper")).toBeInTheDocument();
    expect(screen.getByText("Katherine Johnson")).toBeInTheDocument();
    expect(screen.getAllByText(/— Attendee/)).toHaveLength(2);
    expect(screen.getByText(/— Songwriter Slot/)).toBeInTheDocument();
  });

  it("shows the combined count without a tier label for a logged-out viewer with multiple tiers", async () => {
    const songwriterSlotSection = {
      ...rsvpSection,
      tierId: 2,
      label: "Songwriter Slot",
      count: 1,
      attendees: [
        {
          id: "u3",
          name: "Katherine Johnson",
          image: null,
          profileLinkable: true,
        },
      ],
    };
    renderPage({
      userId: null,
      sections: [rsvpSection, songwriterSlotSection],
    });

    expect(await screen.findByText(/3 people are going\./)).toBeInTheDocument();
  });

  it("does not show a tier label when only one tier has confirmed attendees", async () => {
    const emptySongwriterSlotSection = {
      ...rsvpSection,
      tierId: 2,
      label: "Songwriter Slot",
      count: 0,
      attendees: [],
    };
    renderPage({
      userId: "u1",
      sections: [rsvpSection, emptySongwriterSlotSection],
    });

    await screen.findByText("Who’s Coming");
    expect(screen.queryByText(/— Attendee/)).not.toBeInTheDocument();
  });
});

describe("events/detail — series link", () => {
  it("links to the series page when part of a public series", async () => {
    renderPage({
      seriesLink: {
        slug: "cp-coffee",
        seriesName: "C&P Coffee",
        categoryName: "Showcase",
      },
    });

    const link = await screen.findByRole("link", {
      name: "Part of the C&P Coffee showcase series",
    });
    expect(link).toHaveAttribute("href", "/series/cp-coffee");
  });

  it("renders nothing when the event has no seriesLink", async () => {
    renderPage({ seriesLink: null });

    await screen.findByText("Test Attendee Series");
    expect(screen.queryByText(/Part of the/)).not.toBeInTheDocument();
  });
});

describe("events/detail — apply section login gate", () => {
  it("shows a login link instead of the application form when logged out", async () => {
    renderPage({ userId: null, sections: [applySection] });

    await user.click(
      await screen.findByRole("button", { name: "Register as Performer" }),
    );

    const loginLink = await screen.findByRole("link", {
      name: "Log in to apply",
    });
    expect(loginLink).toHaveAttribute(
      "href",
      `/login?redirect=${encodeURIComponent("/events/1")}`,
    );
    expect(
      screen.queryByRole("button", { name: "Submit" }),
    ).not.toBeInTheDocument();
  });

  it("shows the application form when logged in", async () => {
    renderPage({ userId: "u1", sections: [applySection] });

    await user.click(
      await screen.findByRole("button", { name: "Register as Performer" }),
    );

    expect(
      await screen.findByRole("button", { name: "Submit" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Log in to apply" }),
    ).not.toBeInTheDocument();
  });
});

describe("events/detail — description", () => {
  it("renders the event's description when present", async () => {
    renderPage({
      effective: {
        ...baseLoaderData.effective,
        description: "Bring your own songs and an open mind.",
      },
    });

    expect(
      await screen.findByText("Bring your own songs and an open mind."),
    ).toBeInTheDocument();
  });

  it("renders nothing when there is no description", async () => {
    renderPage();

    await screen.findByText("Test Attendee Series");
    expect(
      screen.queryByText("Bring your own songs and an open mind."),
    ).not.toBeInTheDocument();
  });
});

describe("events/detail — RSVP action errors", () => {
  const rsvpOpenSection = {
    ...rsvpSection,
    price: null,
    registrationOpen: true,
    resumeClientSecret: null,
    fields: [],
    userRegistration: null,
  };

  it("shows an error returned by the RSVP action inside the dialog", async () => {
    renderPage({ userId: "u1", sections: [rsvpOpenSection] }, () => ({
      error: "Sorry, this tier just filled up",
    }));

    await user.click(
      await screen.findByRole("button", { name: "Register as Attendee" }),
    );
    expect(
      screen.queryByText(/Sorry, this tier just filled up/),
    ).not.toBeInTheDocument();

    await user.click(await screen.findByRole("button", { name: "RSVP" }));

    expect(
      await screen.findByText("⚠ Sorry, this tier just filled up"),
    ).toBeInTheDocument();
  });
});

// #174 — a plain RSVP tier's database-driven fields (registrationTierFields),
// extended from the approval-only "apply" flow to RsvpButton.
describe("events/detail — RSVP with fields (#174)", () => {
  const dietaryField = {
    id: 1,
    slug: "dietary",
    label: "Dietary restrictions",
    description: null,
    fieldType: "text" as const,
    required: true,
  };

  it("reveals the tier's fields once RSVP is clicked", async () => {
    renderPage({
      userId: "u1",
      sections: [
        {
          ...rsvpSection,
          price: null,
          registrationOpen: true,
          resumeClientSecret: null,
          fields: [dietaryField],
          userRegistration: null,
        },
      ],
    });

    await user.click(
      await screen.findByRole("button", { name: "Register as Attendee" }),
    );
    expect(screen.queryByText(/Dietary restrictions/)).not.toBeInTheDocument();

    await user.click(await screen.findByRole("button", { name: "RSVP" }));
    expect(await screen.findByText(/Dietary restrictions/)).toBeInTheDocument();
  });

  it("pre-fills the edit dialog with the member's existing answers", async () => {
    renderPage({
      userId: "u1",
      sections: [
        {
          ...rsvpSection,
          price: null,
          registrationOpen: true,
          resumeClientSecret: null,
          fields: [dietaryField],
          userRegistration: {
            id: 42,
            status: "confirmed",
            hasPaymentMethod: false,
            answers: { dietary: "Vegan" },
          },
        },
      ],
    });

    await user.click(
      await screen.findByRole("button", { name: "✓ You're going" }),
    );
    await user.click(await screen.findByRole("button", { name: "Edit RSVP" }));

    const dialog = await screen.findByRole("dialog", {
      name: "Edit your RSVP",
    });
    expect(within(dialog).getByDisplayValue("Vegan")).toBeInTheDocument();
  });

  it("discards unsaved edits when the edit dialog is reopened", async () => {
    renderPage({
      userId: "u1",
      sections: [
        {
          ...rsvpSection,
          price: null,
          registrationOpen: true,
          resumeClientSecret: null,
          fields: [dietaryField],
          userRegistration: {
            id: 42,
            status: "confirmed",
            hasPaymentMethod: false,
            answers: { dietary: "Vegan" },
          },
        },
      ],
    });
    await user.click(
      await screen.findByRole("button", { name: "✓ You're going" }),
    );
    const openEditor = async () => {
      await user.click(
        await screen.findByRole("button", { name: "Edit RSVP" }),
      );
      return screen.findByRole("dialog", { name: "Edit your RSVP" });
    };

    let dialog = await openEditor();
    await user.type(within(dialog).getByDisplayValue("Vegan"), " and nuts");
    await user.click(
      within(dialog).getByRole("button", { name: "Cancel RSVP" }),
    );
    await user.click(screen.getByRole("button", { name: "Close" }));
    dialog = await openEditor();

    expect(within(dialog).getByDisplayValue("Vegan")).toBeInTheDocument();
  });
});

describe("events/detail — performing list", () => {
  it("links a performer's avatar and name to their profile", async () => {
    renderPage({
      performers: [
        {
          id: 1,
          name: "Ada Lovelace",
          url: null,
          profile: { userId: "u1", image: "/ada.png" },
        },
      ],
    });

    const nameLink = await screen.findByRole("link", { name: "Ada Lovelace" });
    expect(nameLink).toHaveAttribute("href", "/members/u1");
    const avatarLink = screen.getByRole("link", {
      name: "Ada Lovelace's profile",
    });
    expect(avatarLink).toHaveAttribute("href", "/members/u1");
    expect(avatarLink.querySelector("img")).toHaveAttribute("src", "/ada.png");
  });

  it("puts the performer's own link after the name, separate from the profile link", async () => {
    renderPage({
      performers: [
        {
          id: 1,
          name: "Ada Lovelace",
          url: "https://www.ada.example.com/band",
          profile: { userId: "u1", image: null },
        },
      ],
    });

    expect(
      await screen.findByRole("link", { name: "Ada Lovelace" }),
    ).toHaveAttribute("href", "/members/u1");
    const external = screen.getByRole("link", { name: "ada.example.com" });
    expect(external).toHaveAttribute(
      "href",
      "https://www.ada.example.com/band",
    );
    expect(external).toHaveAttribute("target", "_blank");
  });

  it("still shows the performer's own link when their profile isn't viewable", async () => {
    renderPage({
      performers: [
        {
          id: 1,
          name: "Ada Lovelace",
          url: "https://ada.example.com/",
          profile: null,
        },
      ],
    });

    expect(await screen.findByText("Ada Lovelace")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Ada Lovelace" })).toBeNull();
    expect(
      screen.getByRole("link", { name: "ada.example.com" }),
    ).toHaveAttribute("href", "https://ada.example.com/");
  });

  it("shows initials and no profile link when the profile isn't viewable", async () => {
    renderPage({
      performers: [{ id: 1, name: "Ada Lovelace", url: null, profile: null }],
    });

    expect(await screen.findByText("Ada Lovelace")).toBeInTheDocument();
    expect(screen.getByText("AL")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Ada Lovelace/ })).toBeNull();
  });
});

describe("events/detail — comments", () => {
  const topLevelComment: EventComment = {
    id: 1,
    parentCommentId: null,
    body: "Great show!",
    createdAt: new Date("2026-08-16T02:00:00Z"),
    authorId: "u1",
    authorName: "Ada Lovelace",
    authorImage: null,
    authorProfileLinkable: true,
    reportedByViewer: false,
    hidden: false,
  };
  const reply: EventComment = {
    id: 2,
    parentCommentId: 1,
    body: "Agreed!",
    createdAt: new Date("2026-08-16T03:00:00Z"),
    authorId: "u2",
    authorName: "Grace Hopper",
    authorImage: null,
    authorProfileLinkable: true,
    reportedByViewer: false,
    hidden: false,
  };

  it("shows only a count and a login prompt to a logged-out viewer", async () => {
    renderPage({ userId: null, comments: [], commentCount: 3 });

    expect(await screen.findByText(/3 comments\./)).toBeInTheDocument();
    expect(screen.queryByPlaceholderText("Write a comment…")).toBeNull();
    expect(screen.queryByText("Great show!")).toBeNull();
    const loginLink = screen.getByRole("link", { name: "Log in" });
    expect(loginLink).toHaveAttribute(
      "href",
      `/login?redirect=${encodeURIComponent("/events/1")}`,
    );
  });

  it("singularizes the count for a logged-out viewer", async () => {
    renderPage({ userId: null, commentCount: 1 });
    expect(await screen.findByText(/1 comment\./)).toBeInTheDocument();
  });

  it("says there are no comments yet to a logged-out viewer when the thread is empty", async () => {
    renderPage({ userId: null, commentCount: 0 });
    expect(await screen.findByText(/No comments yet\./)).toBeInTheDocument();
  });

  it("links a commenter's name and avatar to their profile", async () => {
    renderPage({
      userId: "u2",
      comments: [{ ...topLevelComment, authorImage: "/ada.png" }],
    });

    const link = await screen.findByRole("link", { name: /Ada Lovelace/ });
    expect(link).toHaveAttribute("href", "/members/u1");
    expect(link.querySelector("img")).not.toBeNull();
  });

  it("doesn't link a commenter whose profile isn't viewable", async () => {
    renderPage({
      userId: "u2",
      comments: [{ ...topLevelComment, authorProfileLinkable: false }],
    });

    await screen.findByText("Ada Lovelace");
    expect(screen.queryByRole("link", { name: /Ada Lovelace/ })).toBeNull();
  });

  it("shows 'No comments yet.' when there are none", async () => {
    renderPage({ userId: "u1", comments: [] });

    expect(await screen.findByText("No comments yet.")).toBeInTheDocument();
  });

  it("hides the comment form and shows a disabled notice when comments are disabled", async () => {
    renderPage({
      userId: "u1",
      comments: [topLevelComment],
      event: { ...baseLoaderData.event, commentsEnabled: false },
    });

    await screen.findByText("Great show!");
    expect(
      screen.getByText("Comments are disabled for this event."),
    ).toBeInTheDocument();
    expect(screen.queryByPlaceholderText("Write a comment…")).toBeNull();
    expect(screen.queryByRole("button", { name: "Reply" })).toBeNull();
  });

  it("nests a reply under its parent comment", async () => {
    renderPage({ userId: "u1", comments: [topLevelComment, reply] });

    await screen.findByText("Great show!");
    expect(screen.getByText("Agreed!")).toBeInTheDocument();
    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();
    expect(screen.getByText("Grace Hopper")).toBeInTheDocument();
  });

  it("submits a new top-level comment and clears the textarea on success", async () => {
    renderPage({ userId: "u1", comments: [] }, () => ({
      comment: { ...topLevelComment, id: 99 },
    }));

    const textarea = await screen.findByPlaceholderText("Write a comment…");
    await user.type(textarea, "Nice job!");
    await user.click(screen.getByRole("button", { name: "Post comment" }));

    await screen.findByDisplayValue("");
    expect(textarea).toHaveValue("");
  });

  it("shows an error message returned by the action", async () => {
    renderPage({ userId: "u1", comments: [] }, () => ({
      error: "Comment can't be empty",
    }));

    const textarea = await screen.findByPlaceholderText("Write a comment…");
    await user.type(textarea, "x");
    await user.click(screen.getByRole("button", { name: "Post comment" }));

    expect(
      await screen.findByText("⚠ Comment can't be empty"),
    ).toBeInTheDocument();
  });

  it("opens a reply form scoped to the clicked comment", async () => {
    renderPage({ userId: "u1", comments: [topLevelComment] });

    await user.click(await screen.findByRole("button", { name: "Reply" }));

    expect(screen.getByPlaceholderText("Write a reply…")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reply" })).toBeInTheDocument();
  });

  it("closes a reply form once the reply posts", async () => {
    renderPage({ userId: "u1", comments: [topLevelComment] }, () => ({
      comment: reply,
    }));

    await user.click(await screen.findByRole("button", { name: "Reply" }));
    await user.type(screen.getByPlaceholderText("Write a reply…"), "Agreed!");
    await user.click(screen.getByRole("button", { name: "Reply" }));

    await waitFor(() =>
      expect(screen.queryByPlaceholderText("Write a reply…")).toBeNull(),
    );
  });

  it("does not show a Report button on the viewer's own comment", async () => {
    renderPage({ userId: "u1", comments: [topLevelComment] });

    await screen.findByText("Great show!");
    expect(
      screen.queryByRole("button", { name: "Report" }),
    ).not.toBeInTheDocument();
  });

  it("shows a Report button on someone else's comment and marks it Reported after submitting", async () => {
    renderPage({ userId: "u2", comments: [topLevelComment] }, () => ({
      ok: true,
    }));

    await user.click(await screen.findByRole("button", { name: "Report" }));
    // Nothing is submitted until the confirmation dialog is accepted.
    expect(screen.queryByText("Reported")).not.toBeInTheDocument();
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Report" }));

    expect(await screen.findByText("Reported")).toBeInTheDocument();
  });

  it("shows 'Reported' immediately for a comment the viewer already reported, without a fresh click", async () => {
    renderPage({
      userId: "u2",
      comments: [{ ...topLevelComment, reportedByViewer: true }],
    });

    expect(await screen.findByText("Reported")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Report" }),
    ).not.toBeInTheDocument();
  });

  it("renders a placeholder for a hidden comment instead of its body or author", async () => {
    renderPage({
      userId: "u1",
      comments: [
        { ...topLevelComment, hidden: true, body: "", authorName: "" },
      ],
    });

    expect(
      await screen.findByText("This comment was removed by a moderator."),
    ).toBeInTheDocument();
    expect(screen.queryByText("Great show!")).not.toBeInTheDocument();
    expect(screen.queryByText("Ada Lovelace")).not.toBeInTheDocument();
  });

  it("keeps a reply nested under a hidden parent instead of orphaning it", async () => {
    renderPage({
      userId: "u1",
      comments: [
        { ...topLevelComment, hidden: true, body: "", authorName: "" },
        reply,
      ],
    });

    await screen.findByText("This comment was removed by a moderator.");
    expect(screen.getByText("Agreed!")).toBeInTheDocument();
    expect(screen.getByText("Grace Hopper")).toBeInTheDocument();
  });
});

describe("events/detail — inline comment moderation (#144 follow-up)", () => {
  const topLevelComment: EventComment = {
    id: 1,
    parentCommentId: null,
    body: "Great show!",
    createdAt: new Date("2026-08-16T02:00:00Z"),
    authorId: "u1",
    authorName: "Ada Lovelace",
    authorImage: null,
    authorProfileLinkable: true,
    reportedByViewer: false,
    hidden: false,
  };
  const report: CommentReportSummary = {
    reportCount: 2,
    reasons: ["Spam", "Off-topic"],
    authorBanned: false,
  };

  it("shows no moderation indicator for a non-moderator, even with reports", async () => {
    renderPage({
      userId: "u2",
      comments: [topLevelComment],
      isModerator: false,
      commentReportSummaries: { 1: report },
    });

    await screen.findByText("Great show!");
    expect(screen.queryByText(/Reported/)).not.toBeInTheDocument();
  });

  it("shows no moderation indicator for a moderator on a comment without reports", async () => {
    renderPage({
      userId: "admin1",
      comments: [topLevelComment],
      isModerator: true,
      commentReportSummaries: {},
    });

    await screen.findByText("Great show!");
    expect(screen.queryByText(/Reported/)).not.toBeInTheDocument();
  });

  it("shows a moderation indicator with the report count for a moderator", async () => {
    renderPage({
      userId: "admin1",
      comments: [topLevelComment],
      isModerator: true,
      commentReportSummaries: { 1: report },
    });

    expect(
      await screen.findByRole("button", { name: "⚠ Reported (2)" }),
    ).toBeInTheDocument();
  });

  it("opens a popover with report reasons and moderation tools", async () => {
    renderPage({
      userId: "admin1",
      comments: [topLevelComment],
      isModerator: true,
      commentReportSummaries: { 1: report },
    });

    await user.click(
      await screen.findByRole("button", { name: "⚠ Reported (2)" }),
    );

    expect(screen.getByText("Spam; Off-topic")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Dismiss" })).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Suspend account…" }),
    ).toHaveAttribute("href", "/admin/users/u1");
  });

  it("hides the suspend link when the author is already suspended", async () => {
    renderPage({
      userId: "admin1",
      comments: [topLevelComment],
      isModerator: true,
      commentReportSummaries: { 1: { ...report, authorBanned: true } },
    });

    await user.click(
      await screen.findByRole("button", { name: "⚠ Reported (2)" }),
    );

    expect(screen.getByText("Account suspended")).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Suspend account…" }),
    ).not.toBeInTheDocument();
  });

  it("submits a delete after confirming, and closes the popover", async () => {
    renderPage(
      {
        userId: "admin1",
        comments: [topLevelComment],
        isModerator: true,
        commentReportSummaries: { 1: report },
      },
      () => ({ ok: true }),
    );

    await user.click(
      await screen.findByRole("button", { name: "⚠ Reported (2)" }),
    );
    await user.click(screen.getByRole("button", { name: "Delete" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Delete this comment?",
    });
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));

    await screen.findByText("⚠ Reported (2)");
    expect(screen.queryByText("Delete this comment?")).not.toBeInTheDocument();
  });

  it("submits an edited body from the popover", async () => {
    renderPage(
      {
        userId: "admin1",
        comments: [topLevelComment],
        isModerator: true,
        commentReportSummaries: { 1: report },
      },
      () => ({ ok: true }),
    );

    await user.click(
      await screen.findByRole("button", { name: "⚠ Reported (2)" }),
    );
    await user.click(screen.getByRole("button", { name: "Edit" }));
    const textarea = screen.getByDisplayValue("Great show!");
    await user.clear(textarea);
    await user.type(textarea, "Edited by moderator");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("⚠ Reported (2)")).toBeInTheDocument();
  });

  it("dismisses the reports from the popover", async () => {
    renderPage(
      {
        userId: "admin1",
        comments: [topLevelComment],
        isModerator: true,
        commentReportSummaries: { 1: report },
      },
      () => ({ ok: true }),
    );

    await user.click(
      await screen.findByRole("button", { name: "⚠ Reported (2)" }),
    );
    await user.click(screen.getByRole("button", { name: "Dismiss" }));

    expect(await screen.findByText("⚠ Reported (2)")).toBeInTheDocument();
  });
});

describe("events/detail — past events (#370)", () => {
  it("offers a signup button and add-to-calendar for an upcoming event", async () => {
    renderPage({ sections: [{ ...rsvpSection, registrationOpen: true }] });

    await screen.findByText("Test Attendee Series");
    expect(
      screen.getByRole("button", { name: "Register as Attendee" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Add to calendar/i)).toBeInTheDocument();
    expect(
      screen.queryByText("This event has already taken place."),
    ).not.toBeInTheDocument();
  });

  it("drops the signup button and add-to-calendar and says the event has happened", async () => {
    renderPage({
      hasHappened: true,
      sections: [{ ...rsvpSection, registrationOpen: true }],
    });

    await screen.findByText(/This event has already taken place\./);
    expect(
      screen.queryByRole("button", { name: "Register as Attendee" }),
    ).toBeNull();
    expect(screen.queryByText(/Add to calendar/i)).toBeNull();
  });
});
