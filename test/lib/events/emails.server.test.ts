import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
  vi,
} from "vitest";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import { eventCategories, events } from "~/lib/db/schema";
import { eventTimes } from "~/test/events";

const { mockSendMail } = vi.hoisted(() => ({
  mockSendMail: vi.fn<() => Promise<object>>(async () => ({})),
}));

// These functions send through ~/lib/mail.server's app-wide singleton,
// which is built from real SES config at module-load time (see that file)
// — mock it wholesale rather than let a real transport get constructed.
vi.mock("~/lib/mail.server", () => ({
  mailTransport: { sendMail: mockSendMail },
}));

const {
  sendRsvpConfirmation,
  sendWaitlistNotice,
  sendRsvpCancellation,
  sendHostRsvpNotification,
  sendHostCancellationNotification,
  sendHostWaitlistPromotionNotification,
  sendHostApplicationSubmittedNotification,
  sendHostApplicationDecidedNotification,
  sendApplicationWithdrawalConfirmation,
  sendHostApplicationWithdrawnNotification,
  sendHostCommentNotification,
  sendEventCommentNotification,
  sendCommentReplyNotification,
  sendReportedNotification,
} = await import("~/lib/events/emails.server");

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

beforeEach(() => {
  mockSendMail.mockClear();
});

async function seedEvent() {
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Open Mic", slug: "open-mic" })
    .returning({ id: eventCategories.id });
  const [event] = await db
    .insert(events)
    .values({
      categoryId: category.id,
      originalDate: "2999-01-01",
      ...eventTimes({
        date: "2999-01-01",
        startTime: "19:00:00",
        endTime: "21:00:00",
      }),
      title: "Test Event",
    })
    .returning();
  return event;
}

const attendee = { name: "Jamie", email: "jamie@example.com" };
const host = { name: "Host", email: "host@example.com" };

describe("sendRsvpConfirmation", () => {
  it("sends both an html and a text body", async () => {
    const event = await seedEvent();

    await sendRsvpConfirmation(attendee, event, null);

    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "jamie@example.com",
        subject: expect.stringContaining("RSVP confirmed"),
        html: expect.stringContaining("<html"),
        text: expect.stringContaining("Jamie"),
      }),
    );
  });
});

describe("sendWaitlistNotice", () => {
  it("sends both an html and a text body", async () => {
    const event = await seedEvent();

    await sendWaitlistNotice(attendee, event, null);

    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "jamie@example.com",
        subject: expect.stringContaining("waitlist"),
        html: expect.stringContaining("<html"),
        text: expect.stringContaining("Jamie"),
      }),
    );
  });
});

describe("sendRsvpCancellation", () => {
  it("sends both an html and a text body", async () => {
    const event = await seedEvent();

    await sendRsvpCancellation(attendee, event, null, "confirmed");

    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "jamie@example.com",
        subject: expect.stringContaining("RSVP cancelled"),
        html: expect.stringContaining("<html"),
        text: expect.stringContaining("Jamie"),
      }),
    );
  });
});

describe("sendHostRsvpNotification", () => {
  it("sends both an html and a text body", async () => {
    const event = await seedEvent();

    await sendHostRsvpNotification(host, attendee, event, null, "confirmed");

    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "host@example.com",
        subject: expect.stringContaining("New RSVP"),
        html: expect.stringContaining("<html"),
        text: expect.stringContaining("Jamie"),
      }),
    );
  });
});

describe("sendHostCancellationNotification", () => {
  it("sends both an html and a text body", async () => {
    const event = await seedEvent();

    await sendHostCancellationNotification(
      host,
      attendee,
      event,
      null,
      "confirmed",
    );

    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "host@example.com",
        subject: expect.stringContaining("RSVP cancelled"),
        html: expect.stringContaining("<html"),
        text: expect.stringContaining("Jamie"),
      }),
    );
  });
});

describe("sendHostWaitlistPromotionNotification", () => {
  it("sends both an html and a text body", async () => {
    const event = await seedEvent();

    await sendHostWaitlistPromotionNotification(host, attendee, event, null);

    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "host@example.com",
        subject: expect.stringContaining("Waitlist spot filled"),
        html: expect.stringContaining("<html"),
        text: expect.stringContaining("Jamie"),
      }),
    );
  });
});

describe("sendHostApplicationSubmittedNotification", () => {
  it("sends both an html and a text body", async () => {
    const event = await seedEvent();

    await sendHostApplicationSubmittedNotification(
      host,
      attendee,
      "Performer",
      event,
      null,
    );

    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "host@example.com",
        replyTo: "jamie@example.com",
        subject: expect.stringContaining("New application"),
        html: expect.stringContaining("<html"),
        text: expect.stringContaining("Jamie"),
      }),
    );
  });
});

describe("sendHostApplicationDecidedNotification", () => {
  it("sends both an html and a text body", async () => {
    const event = await seedEvent();

    await sendHostApplicationDecidedNotification(
      host,
      attendee,
      "Performer",
      event,
      null,
      "accepted",
    );

    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "host@example.com",
        subject: expect.stringContaining("Application approved"),
        html: expect.stringContaining("<html"),
        text: expect.stringContaining("Jamie"),
      }),
    );
  });
});

describe("sendApplicationWithdrawalConfirmation", () => {
  it("sends both an html and a text body", async () => {
    const event = await seedEvent();

    await sendApplicationWithdrawalConfirmation(
      attendee,
      "Performer",
      event,
      null,
    );

    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "jamie@example.com",
        subject: expect.stringContaining("Application withdrawn"),
        html: expect.stringContaining("<html"),
        text: expect.stringContaining("Jamie"),
      }),
    );
  });
});

describe("sendHostApplicationWithdrawnNotification", () => {
  it("sends both an html and a text body", async () => {
    const event = await seedEvent();

    await sendHostApplicationWithdrawnNotification(
      host,
      attendee,
      "Performer",
      event,
      null,
    );

    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "host@example.com",
        subject: expect.stringContaining("Application withdrawn"),
        html: expect.stringContaining("<html"),
        text: expect.stringContaining("Jamie"),
      }),
    );
  });
});

describe("sendHostCommentNotification", () => {
  it("sends the comment body as a quote and links to the plain event page, not /manage", async () => {
    const event = await seedEvent();

    await sendHostCommentNotification(
      host,
      attendee,
      event,
      null,
      "Great song!",
    );

    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "host@example.com",
        subject: expect.stringContaining("New comment"),
        html: expect.stringContaining(
          `https://www.songwritersinseattle.com/events/${event.id}"`,
        ),
        text: expect.stringContaining("Great song!"),
      }),
    );
    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        html: expect.not.stringContaining("/manage"),
      }),
    );
  });
});

describe("sendEventCommentNotification", () => {
  it("addresses the attendee, not the host, with the comment as a quote", async () => {
    const event = await seedEvent();

    await sendEventCommentNotification(
      attendee,
      host,
      event,
      null,
      "Great song!",
    );

    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "jamie@example.com",
        subject: expect.stringContaining("New comment"),
        html: expect.stringContaining(
          `https://www.songwritersinseattle.com/events/${event.id}"`,
        ),
        text: expect.stringContaining("Great song!"),
      }),
    );
  });
});

describe("sendCommentReplyNotification", () => {
  it("sends both an html and a text body", async () => {
    const event = await seedEvent();

    await sendCommentReplyNotification(
      attendee,
      host,
      event,
      null,
      "Thanks for the feedback",
    );

    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "jamie@example.com",
        subject: expect.stringContaining("New reply"),
        text: expect.stringContaining("Thanks for the feedback"),
      }),
    );
  });
});

describe("sendReportedNotification", () => {
  const summary = {
    subject: "Comment reported: Open Mic",
    description: 'a comment on "Open Mic"',
    url: "/admin/events/comments",
    ctaLabel: "Review in moderation queue",
  };

  it("links to the moderation queue and quotes the summary's quote", async () => {
    const admin = { name: "Admin", email: "admin@example.com" };

    await sendReportedNotification(
      admin,
      attendee,
      { ...summary, quote: "Spammy content" },
      "Off-topic",
    );

    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "admin@example.com",
        subject: "Comment reported: Open Mic",
        html: expect.stringContaining(
          "https://www.songwritersinseattle.com/admin/events/comments",
        ),
        text: expect.stringContaining("Spammy content"),
      }),
    );
    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({ text: expect.stringContaining("Off-topic") }),
    );
  });

  it("omits the reason clause when none is given", async () => {
    const admin = { name: "Admin", email: "admin@example.com" };

    await sendReportedNotification(admin, attendee, summary, null);

    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        text: expect.not.stringContaining("reason"),
      }),
    );
  });
});
