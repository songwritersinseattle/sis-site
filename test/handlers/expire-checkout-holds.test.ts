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
import { eq } from "drizzle-orm";
import type Stripe from "stripe";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
} from "~/test/db";
import {
  eventCategories,
  events,
  eventTierSettings,
  payments,
  registrationTiers,
  registrations,
  user,
} from "~/lib/db/schema";
import { expireStaleHolds } from "../../app/handlers/expire-checkout-holds";
import { sendWaitlistPromotionNotificationJob } from "~/jobs/sendWaitlistPromotionNotification";
import { runJobInline } from "~/test/runJobInline";
import { eventTimes } from "~/test/events";

runJobInline(sendWaitlistPromotionNotificationJob);

// Promotion emails go out through the app's mail transport singleton
// (notifyPromotions -> emails.server), which needs real SES/SMTP config —
// replaced with one shared fake.
const sendMail = vi.hoisted(() =>
  vi.fn<(mail: unknown) => Promise<object>>(async () => ({})),
);
vi.mock("~/lib/mail.server", () => ({ mailTransport: { sendMail } }));

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
beforeEach(() => {
  sendMail.mockClear();
});
afterEach(rollbackDb);

async function seedHold(opts: {
  userId: string;
  expiresAt: Date;
  withPayment?: boolean;
}) {
  await db
    .insert(user)
    .values({
      id: opts.userId,
      name: opts.userId,
      email: `${opts.userId}@example.com`,
    })
    .onConflictDoNothing();
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Open Mic", slug: `open-mic-${opts.userId}` })
    .returning({ id: eventCategories.id });
  const [tier] = await db
    .insert(registrationTiers)
    .values({ categoryId: category.id, name: "Attendee", slug: "attendee" })
    .returning({ id: registrationTiers.id });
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
    .returning({ id: events.id });
  const [registration] = await db
    .insert(registrations)
    .values({
      eventId: event.id,
      tierId: tier.id,
      userId: opts.userId,
      status: "awaiting_payment",
      expiresAt: opts.expiresAt,
    })
    .returning({ id: registrations.id });
  if (opts.withPayment !== false) {
    await db.insert(payments).values({
      registrationId: registration.id,
      stripePaymentIntentId: `pi_${opts.userId}`,
      amount: 1000,
      currency: "usd",
      status: "pending",
    });
  }
  return {
    registrationId: registration.id,
    eventId: event.id,
    tierId: tier.id,
  };
}

function fakeStripe() {
  return {
    paymentIntents: {
      cancel: vi.fn<(paymentIntentId: string) => Promise<Stripe.PaymentIntent>>(
        async () => ({}) as Stripe.PaymentIntent,
      ),
      create:
        vi.fn<
          (
            params: Stripe.PaymentIntentCreateParams,
          ) => Promise<Stripe.PaymentIntent>
        >(),
    },
    refunds: {
      create:
        vi.fn<(params: Stripe.RefundCreateParams) => Promise<Stripe.Refund>>(),
    },
  };
}

function fakeMailTransport() {
  return { sendMail };
}

describe("expireStaleHolds", () => {
  it("cancels the PaymentIntent and marks an expired hold cancelled", async () => {
    const { registrationId } = await seedHold({
      userId: "u1",
      expiresAt: new Date(Date.now() - 60_000),
    });
    const stripe = fakeStripe();

    const result = await expireStaleHolds(db, stripe, new Date());

    expect(result.expiredCount).toBe(1);
    expect(stripe.paymentIntents.cancel).toHaveBeenCalledWith("pi_u1");
    const reg = await db.query.registrations.findFirst({
      where: eq(registrations.id, registrationId),
    });
    expect(reg?.status).toBe("cancelled");
  });

  it("leaves a hold that hasn't expired yet alone", async () => {
    const { registrationId } = await seedHold({
      userId: "u1",
      expiresAt: new Date(Date.now() + 60_000),
    });
    const stripe = fakeStripe();

    const result = await expireStaleHolds(db, stripe, new Date());

    expect(result.expiredCount).toBe(0);
    expect(stripe.paymentIntents.cancel).not.toHaveBeenCalled();
    const reg = await db.query.registrations.findFirst({
      where: eq(registrations.id, registrationId),
    });
    expect(reg?.status).toBe("awaiting_payment");
  });

  it("promotes the next waitlisted registrant for the freed tier", async () => {
    const { eventId, tierId } = await seedHold({
      userId: "u1",
      expiresAt: new Date(Date.now() - 60_000),
    });
    await db
      .insert(user)
      .values({ id: "u2", name: "u2", email: "u2@example.com" });
    const [waitlisted] = await db
      .insert(registrations)
      .values({ eventId, tierId, userId: "u2", status: "waitlisted" })
      .returning({ id: registrations.id });

    const mailTransport = fakeMailTransport();
    await expireStaleHolds(db, fakeStripe(), new Date());

    const promoted = await db.query.registrations.findFirst({
      where: eq(registrations.id, waitlisted.id),
    });
    expect(promoted?.status).toBe("confirmed");
    expect(mailTransport.sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "u2@example.com",
        subject: expect.stringContaining("You're off the waitlist"),
        html: expect.stringContaining("<html"),
      }),
    );
  });

  describe("the waitlist sweep", () => {
    async function seedWaitlistBehindLiveHold(capacity: number) {
      const { eventId, tierId } = await seedHold({
        userId: "u1",
        expiresAt: new Date(Date.now() + 60 * 60_000),
      });
      await db.insert(eventTierSettings).values({ eventId, tierId, capacity });
      await db
        .insert(user)
        .values({ id: "u2", name: "u2", email: "u2@example.com" });
      const [waitlisted] = await db
        .insert(registrations)
        .values({ eventId, tierId, userId: "u2", status: "waitlisted" })
        .returning({ id: registrations.id });
      return { eventId, waitlistedId: waitlisted.id };
    }

    it("fills a spot that nothing asked it to, such as one an admin opened by raising a capacity", async () => {
      const { waitlistedId } = await seedWaitlistBehindLiveHold(2);

      const result = await expireStaleHolds(db, fakeStripe(), new Date());

      expect(result).toEqual({ expiredCount: 0, promotedCount: 1 });
      const promoted = await db.query.registrations.findFirst({
        where: eq(registrations.id, waitlistedId),
      });
      expect(promoted?.status).toBe("confirmed");
    });

    it("leaves the waitlist alone while the tier is still full", async () => {
      const { waitlistedId } = await seedWaitlistBehindLiveHold(1);

      const result = await expireStaleHolds(db, fakeStripe(), new Date());

      expect(result.promotedCount).toBe(0);
      const waiting = await db.query.registrations.findFirst({
        where: eq(registrations.id, waitlistedId),
      });
      expect(waiting?.status).toBe("waitlisted");
    });

    it("ignores events that are already over", async () => {
      const { eventId, waitlistedId } = await seedWaitlistBehindLiveHold(2);
      await db
        .update(events)
        .set({
          ...eventTimes({ date: "2000-01-01" }),
          originalDate: "2000-01-01",
        })
        .where(eq(events.id, eventId));

      const result = await expireStaleHolds(db, fakeStripe(), new Date());

      expect(result.promotedCount).toBe(0);
      const waiting = await db.query.registrations.findFirst({
        where: eq(registrations.id, waitlistedId),
      });
      expect(waiting?.status).toBe("waitlisted");
    });
  });

  it("still cancels the registration when there's no matching payment row", async () => {
    const { registrationId } = await seedHold({
      userId: "u1",
      expiresAt: new Date(Date.now() - 60_000),
      withPayment: false,
    });
    const stripe = fakeStripe();

    await expireStaleHolds(db, stripe, new Date());

    expect(stripe.paymentIntents.cancel).not.toHaveBeenCalled();
    const reg = await db.query.registrations.findFirst({
      where: eq(registrations.id, registrationId),
    });
    expect(reg?.status).toBe("cancelled");
  });

  it("keeps going when Stripe's cancel call throws (e.g. already succeeded)", async () => {
    const { registrationId } = await seedHold({
      userId: "u1",
      expiresAt: new Date(Date.now() - 60_000),
    });
    const stripe = {
      paymentIntents: {
        cancel: vi.fn<
          (paymentIntentId: string) => Promise<Stripe.PaymentIntent>
        >(async () => {
          throw new Error("PaymentIntent already succeeded");
        }),
        create:
          vi.fn<
            (
              params: Stripe.PaymentIntentCreateParams,
            ) => Promise<Stripe.PaymentIntent>
          >(),
      },
      refunds: {
        create:
          vi.fn<
            (params: Stripe.RefundCreateParams) => Promise<Stripe.Refund>
          >(),
      },
    };

    await expireStaleHolds(db, stripe, new Date());

    const reg = await db.query.registrations.findFirst({
      where: eq(registrations.id, registrationId),
    });
    expect(reg?.status).toBe("cancelled");
  });

  it("sends no email when nobody is waitlisted to promote", async () => {
    await seedHold({
      userId: "u1",
      expiresAt: new Date(Date.now() - 60_000),
    });
    const mailTransport = fakeMailTransport();

    await expireStaleHolds(db, fakeStripe(), new Date());

    expect(mailTransport.sendMail).not.toHaveBeenCalled();
  });

  describe("cascading a charge attempt onto a priced tier's waitlist", () => {
    async function seedPricedWaitlist(opts: {
      eventId: number;
      tierId: number;
      price: number;
    }) {
      await db.insert(eventTierSettings).values({
        eventId: opts.eventId,
        tierId: opts.tierId,
        price: opts.price,
      });
      await db
        .insert(user)
        .values({
          id: "u2",
          name: "u2",
          email: "u2@example.com",
          stripeCustomerId: "cus_2",
        })
        .onConflictDoNothing();
      const [waitlisted] = await db
        .insert(registrations)
        .values({
          eventId: opts.eventId,
          tierId: opts.tierId,
          userId: "u2",
          status: "waitlisted",
          stripePaymentMethodId: "pm_2",
        })
        .returning({ id: registrations.id });
      return waitlisted.id;
    }

    it("emails the 'confirmed' outcome when the off-session charge succeeds", async () => {
      const { eventId, tierId } = await seedHold({
        userId: "u1",
        expiresAt: new Date(Date.now() - 60_000),
      });
      await seedPricedWaitlist({ eventId, tierId, price: 1000 });
      const stripe = fakeStripe();
      stripe.paymentIntents.create.mockResolvedValue({
        id: "pi_2",
        status: "succeeded",
      } as Stripe.PaymentIntent);
      const mailTransport = fakeMailTransport();

      await expireStaleHolds(db, stripe, new Date());

      expect(mailTransport.sendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: "u2@example.com",
          subject: expect.stringContaining("You're off the waitlist"),
          text: expect.stringContaining("We charged your card on file"),
          html: expect.stringContaining("<html"),
        }),
      );
    });

    it("emails the 'awaiting_payment' outcome when the off-session charge is declined", async () => {
      const { eventId, tierId } = await seedHold({
        userId: "u1",
        expiresAt: new Date(Date.now() - 60_000),
      });
      await seedPricedWaitlist({ eventId, tierId, price: 1000 });
      const stripe = fakeStripe();
      stripe.paymentIntents.create.mockResolvedValue({
        id: "pi_2",
        status: "requires_payment_method",
      } as Stripe.PaymentIntent);
      const mailTransport = fakeMailTransport();

      await expireStaleHolds(db, stripe, new Date());

      expect(mailTransport.sendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: "u2@example.com",
          subject: expect.stringContaining("Action needed"),
          html: expect.stringContaining("<html"),
        }),
      );
    });
  });
});
