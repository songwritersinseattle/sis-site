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
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
  insertCredentialAccount,
} from "~/test/db";
import {
  addManualPerformer,
  addPerformerToRoster,
  getEventRosters,
  getRosterProfiles,
  removeFromRoster,
  rejectPerformerRequest,
} from "~/lib/events/roster.server";
import { eq } from "drizzle-orm";
import { insertAttachment } from "~/test/attachments";
import { fileStore } from "~/test/storage";
import {
  coupons,
  eventCategories,
  eventSeries,
  events,
  payments,
  registrationRequests,
  registrationTiers,
  registrations,
  seriesTierDefaults,
  user,
} from "~/lib/db/schema";
import { eventTimes } from "~/test/events";

const createRefund = vi.fn<() => Promise<{ id: string }>>(async () => ({
  id: "re_test_1",
}));
const createPaymentIntent = vi.fn<
  () => Promise<{ id: string; status: string }>
>(async () => ({ id: "pi_test_approve", status: "succeeded" }));
vi.mock("~/lib/stripe.server", () => ({
  getStripeClient: () => ({
    refunds: { create: createRefund },
    paymentIntents: { create: createPaymentIntent },
  }),
}));

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
beforeEach(() => {
  createRefund.mockClear();
  createPaymentIntent.mockClear();
  createPaymentIntent.mockResolvedValue({
    id: "pi_test_approve",
    status: "succeeded",
  });
});
afterEach(rollbackDb);

async function insertFixtures() {
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Showcase", slug: "showcase" })
    .returning({ id: eventCategories.id });
  const [tier] = await db
    .insert(registrationTiers)
    .values({
      categoryId: category.id,
      name: "Performer",
      slug: "performer",
      requiresApproval: true,
    })
    .returning({ id: registrationTiers.id });
  const [series] = await db
    .insert(eventSeries)
    .values({
      name: "Test Series",
      categoryId: category.id,
      startTime: "19:00:00",
      endTime: "21:00:00",
    })
    .returning({ id: eventSeries.id });
  const [event] = await db
    .insert(events)
    .values({
      seriesId: series.id,
      originalDate: "2026-06-13",
      ...eventTimes({
        date: "2026-06-13",
        startTime: "19:00:00",
        endTime: "21:00:00",
      }),
    })
    .returning({ id: events.id });
  return { tierId: tier.id, eventId: event.id, seriesId: series.id };
}

let memberCounter = 0;

async function insertMember() {
  memberCounter += 1;
  const [member] = await db
    .insert(user)
    .values({
      id: `member-${memberCounter}`,
      name: `Member ${memberCounter}`,
      email: `member-${memberCounter}@example.com`,
    })
    .returning({ id: user.id });
  return member.id;
}

const INFO = {
  artistName: "Test Artist",
  email: "artist@example.com",
  contactName: null,
  artistURL: null,
};

describe("addManualPerformer", () => {
  it("creates an accepted request and a confirmed roster entry", async () => {
    const { eventId, tierId } = await insertFixtures();

    const result = await addManualPerformer(
      eventId,
      tierId,
      await insertMember(),
      INFO,
      "note",
      5,
    );
    expect(result).toEqual({ ok: true });

    const requests = await db
      .select()
      .from(registrationRequests)
      .where(eq(registrationRequests.eventId, eventId));
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      status: "accepted",
      additionalInfo: { answers: INFO },
    });

    const regs = await db
      .select()
      .from(registrations)
      .where(eq(registrations.eventId, eventId));
    expect(regs).toHaveLength(1);
    expect(regs[0]).toMatchObject({
      status: "confirmed",
      requestId: requests[0].id,
      notes: "note",
    });
  });

  it("links the request and the registration to the member's account", async () => {
    const { eventId, tierId } = await insertFixtures();
    const memberId = await insertMember();

    await addManualPerformer(eventId, tierId, memberId, INFO, null, null);

    const [request] = await db
      .select()
      .from(registrationRequests)
      .where(eq(registrationRequests.eventId, eventId));
    const [registration] = await db
      .select()
      .from(registrations)
      .where(eq(registrations.eventId, eventId));
    expect(request.userId).toBe(memberId);
    expect(registration.userId).toBe(memberId);
  });

  it("returns an error and writes nothing for an unknown member", async () => {
    const { eventId, tierId } = await insertFixtures();

    const result = await addManualPerformer(
      eventId,
      tierId,
      "no-such-user",
      INFO,
      null,
      null,
    );

    expect(result).toEqual({ error: "That member account doesn't exist" });
    expect(await db.select().from(registrations)).toHaveLength(0);
    expect(await db.select().from(registrationRequests)).toHaveLength(0);
  });

  it("refuses to add a member who's already on the tier's roster", async () => {
    const { eventId, tierId } = await insertFixtures();
    const memberId = await insertMember();
    await addManualPerformer(eventId, tierId, memberId, INFO, null, null);

    const result = await addManualPerformer(
      eventId,
      tierId,
      memberId,
      INFO,
      null,
      null,
    );

    expect(result).toEqual({
      error: expect.stringMatching(/is already on this roster$/),
    });
    expect(await db.select().from(registrations)).toHaveLength(1);
  });

  it("returns an error and writes nothing when the roster is full", async () => {
    const { eventId, tierId } = await insertFixtures();
    await addManualPerformer(
      eventId,
      tierId,
      await insertMember(),
      INFO,
      null,
      1,
    );

    const result = await addManualPerformer(
      eventId,
      tierId,
      await insertMember(),
      { ...INFO, artistName: "Second Artist" },
      null,
      1,
    );
    expect(result).toEqual({ error: "Roster is full" });

    const regs = await db
      .select()
      .from(registrations)
      .where(eq(registrations.eventId, eventId));
    expect(regs).toHaveLength(1);
    const requests = await db
      .select()
      .from(registrationRequests)
      .where(eq(registrationRequests.eventId, eventId));
    expect(requests).toHaveLength(1);
  });

  it("treats null capacity as unlimited", async () => {
    const { eventId, tierId } = await insertFixtures();
    await addManualPerformer(
      eventId,
      tierId,
      await insertMember(),
      INFO,
      null,
      null,
    );
    const result = await addManualPerformer(
      eventId,
      tierId,
      await insertMember(),
      { ...INFO, artistName: "Second Artist" },
      null,
      null,
    );
    expect(result).toEqual({ ok: true });
  });
});

describe("addPerformerToRoster", () => {
  async function insertApplicant(
    eventId: number,
    tierId: number,
    opts: {
      userId?: string;
      stripePaymentMethodId?: string | null;
      couponId?: number | null;
    } = {},
  ) {
    const userId = opts.userId ?? "applicant-1";
    await db
      .insert(user)
      .values({
        id: userId,
        name: "Applicant",
        email: `${userId}@example.com`,
        emailVerified: false,
        stripeCustomerId: "cus_test",
      })
      .onConflictDoNothing();
    const [req] = await db
      .insert(registrationRequests)
      .values({
        eventId,
        tierId,
        userId,
        status: "pending",
        additionalInfo: { artistName: "Test Artist", email: "a@example.com" },
        stripePaymentMethodId:
          opts.stripePaymentMethodId === undefined
            ? "pm_test"
            : opts.stripePaymentMethodId,
        couponId: opts.couponId ?? null,
      })
      .returning();
    return req;
  }

  it("accepts a request on a free tier without attempting a charge", async () => {
    const { eventId, tierId } = await insertFixtures();
    const req = await insertApplicant(eventId, tierId);

    const result = await addPerformerToRoster(eventId, req.id, tierId, null);
    expect(result).toEqual({ ok: true });
    expect(createPaymentIntent).not.toHaveBeenCalled();

    const [registration] = await db
      .select()
      .from(registrations)
      .where(eq(registrations.eventId, eventId));
    expect(registration).toMatchObject({
      status: "confirmed",
      userId: req.userId,
    });

    const [updated] = await db
      .select()
      .from(registrationRequests)
      .where(eq(registrationRequests.id, req.id));
    expect(updated.status).toBe("accepted");
  });

  it("charges the applicant's saved card and records a payment on a priced tier", async () => {
    const { eventId, tierId, seriesId } = await insertFixtures();
    await db
      .insert(seriesTierDefaults)
      .values({ seriesId, tierId, defaultPrice: 1500 });
    const req = await insertApplicant(eventId, tierId);

    const result = await addPerformerToRoster(
      eventId,
      req.id,
      tierId,
      seriesId,
    );
    expect(result).toEqual({ ok: true });
    expect(createPaymentIntent).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 1500,
        customer: "cus_test",
        payment_method: "pm_test",
        off_session: true,
        confirm: true,
      }),
      { idempotencyKey: `roster-approval-${req.id}-pm_test-1500` },
    );

    const [registration] = await db
      .select()
      .from(registrations)
      .where(eq(registrations.eventId, eventId));
    expect(registration.status).toBe("confirmed");

    const [payment] = await db
      .select()
      .from(payments)
      .where(eq(payments.registrationId, registration.id));
    expect(payment).toMatchObject({
      stripePaymentIntentId: "pi_test_approve",
      amount: 1500,
      status: "succeeded",
    });
  });

  it("leaves the request pending and writes nothing when the applicant has no card on file", async () => {
    const { eventId, tierId, seriesId } = await insertFixtures();
    await db
      .insert(seriesTierDefaults)
      .values({ seriesId, tierId, defaultPrice: 1500 });
    const req = await insertApplicant(eventId, tierId, {
      stripePaymentMethodId: null,
    });

    const result = await addPerformerToRoster(
      eventId,
      req.id,
      tierId,
      seriesId,
    );
    expect(result).toEqual({
      error:
        "No card on file for this application — ask the applicant to add one, or add them to the roster manually instead.",
    });
    expect(createPaymentIntent).not.toHaveBeenCalled();

    const regs = await db
      .select()
      .from(registrations)
      .where(eq(registrations.eventId, eventId));
    expect(regs).toHaveLength(0);
    const [unchanged] = await db
      .select()
      .from(registrationRequests)
      .where(eq(registrationRequests.id, req.id));
    expect(unchanged.status).toBe("pending");
  });

  it("leaves the request pending and writes nothing when the charge is declined", async () => {
    const { eventId, tierId, seriesId } = await insertFixtures();
    await db
      .insert(seriesTierDefaults)
      .values({ seriesId, tierId, defaultPrice: 1500 });
    const req = await insertApplicant(eventId, tierId);
    createPaymentIntent.mockResolvedValue({
      id: "pi_declined",
      status: "requires_payment_method",
    });

    const result = await addPerformerToRoster(
      eventId,
      req.id,
      tierId,
      seriesId,
    );
    expect(result).toEqual({
      error:
        "The applicant's card was declined. Ask them to update their payment method, or approve a different applicant.",
    });

    const regs = await db
      .select()
      .from(registrations)
      .where(eq(registrations.eventId, eventId));
    expect(regs).toHaveLength(0);
    const [unchanged] = await db
      .select()
      .from(registrationRequests)
      .where(eq(registrationRequests.id, req.id));
    expect(unchanged.status).toBe("pending");
  });

  it("charges the coupon-discounted amount for a request with a couponId", async () => {
    const { eventId, tierId, seriesId } = await insertFixtures();
    await db
      .insert(seriesTierDefaults)
      .values({ seriesId, tierId, defaultPrice: 1500 });
    const [coupon] = await db
      .insert(coupons)
      .values({ code: "PERF20", discountType: "percent", discountValue: 20 })
      .returning();
    const req = await insertApplicant(eventId, tierId, { couponId: coupon.id });

    const result = await addPerformerToRoster(
      eventId,
      req.id,
      tierId,
      seriesId,
    );
    expect(result).toEqual({ ok: true });
    expect(createPaymentIntent).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 1200 }),
      expect.anything(),
    );

    const [registration] = await db
      .select()
      .from(registrations)
      .where(eq(registrations.eventId, eventId));
    expect(registration).toMatchObject({
      couponId: coupon.id,
      discountAmount: 300,
    });

    const [payment] = await db
      .select()
      .from(payments)
      .where(eq(payments.registrationId, registration.id));
    expect(payment?.amount).toBe(1200);
  });

  it("skips the charge entirely for a 100%-off coupon", async () => {
    const { eventId, tierId, seriesId } = await insertFixtures();
    await db
      .insert(seriesTierDefaults)
      .values({ seriesId, tierId, defaultPrice: 1500 });
    const [coupon] = await db
      .insert(coupons)
      .values({ code: "FREEPERF", discountType: "percent", discountValue: 100 })
      .returning();
    const req = await insertApplicant(eventId, tierId, { couponId: coupon.id });

    const result = await addPerformerToRoster(
      eventId,
      req.id,
      tierId,
      seriesId,
    );
    expect(result).toEqual({ ok: true });
    expect(createPaymentIntent).not.toHaveBeenCalled();

    const [registration] = await db
      .select()
      .from(registrations)
      .where(eq(registrations.eventId, eventId));
    expect(registration).toMatchObject({
      status: "confirmed",
      couponId: coupon.id,
      discountAmount: 1500,
    });
  });

  it("still honors a coupon's discount at approval even after the coupon is deactivated", async () => {
    const { eventId, tierId, seriesId } = await insertFixtures();
    await db
      .insert(seriesTierDefaults)
      .values({ seriesId, tierId, defaultPrice: 1500 });
    const [coupon] = await db
      .insert(coupons)
      .values({ code: "STALE10", discountType: "percent", discountValue: 10 })
      .returning();
    const req = await insertApplicant(eventId, tierId, { couponId: coupon.id });
    await db
      .update(coupons)
      .set({ active: false })
      .where(eq(coupons.id, coupon.id));

    const result = await addPerformerToRoster(
      eventId,
      req.id,
      tierId,
      seriesId,
    );
    expect(result).toEqual({ ok: true });
    expect(createPaymentIntent).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 1350 }),
      expect.anything(),
    );
  });
});

describe("getEventRosters", () => {
  it("reports each entry's latest payment status, or null with no payment", async () => {
    const { eventId, tierId } = await insertFixtures();
    await addManualPerformer(
      eventId,
      tierId,
      await insertMember(),
      INFO,
      null,
      null,
    );
    await addManualPerformer(
      eventId,
      tierId,
      await insertMember(),
      { ...INFO, artistName: "Unpaid Artist", email: "unpaid@example.com" },
      null,
      null,
    );
    const regs = await db
      .select()
      .from(registrations)
      .where(eq(registrations.eventId, eventId))
      .orderBy(registrations.id);
    // A declined charge followed by a successful retry — the later row
    // (higher id) is the one that counts.
    await db.insert(payments).values([
      {
        registrationId: regs[0].id,
        stripePaymentIntentId: "pi_declined",
        amount: 500,
        status: "failed",
      },
      {
        registrationId: regs[0].id,
        stripePaymentIntentId: "pi_retry",
        amount: 500,
        status: "succeeded",
      },
    ]);

    const roster = (await getEventRosters([eventId], tierId)).get(eventId);

    expect(roster?.map((entry) => entry.paymentStatus)).toEqual([
      "succeeded",
      null,
    ]);
  });
});

describe("getRosterProfiles", () => {
  async function addPerformer(
    eventId: number,
    tierId: number,
    profile: {
      profileVisibility?: "public" | "members" | "invisible";
      withPhoto?: boolean;
      claimed?: boolean;
    },
  ) {
    const userId = await insertMember();
    await db
      .update(user)
      .set({
        profileVisibility: profile.profileVisibility ?? "public",
      })
      .where(eq(user.id, userId));
    const photo = profile.withPhoto
      ? await insertAttachment({
          recordType: "user",
          recordId: userId,
          name: "photo",
          createdById: userId,
        })
      : null;
    if (profile.claimed !== false) await insertCredentialAccount(userId);
    await addManualPerformer(eventId, tierId, userId, INFO, null, null);
    const [reg] = await db
      .select({ id: registrations.id })
      .from(registrations)
      .where(eq(registrations.userId, userId));
    return {
      userId,
      registrationId: reg.id,
      photoUrl: photo ? fileStore.url(photo.blob.key) : null,
    };
  }

  it("gives a logged-out viewer public profiles only", async () => {
    const { eventId, tierId } = await insertFixtures();
    const pub = await addPerformer(eventId, tierId, { withPhoto: true });
    const members = await addPerformer(eventId, tierId, {
      profileVisibility: "members",
    });
    const hidden = await addPerformer(eventId, tierId, {
      profileVisibility: "invisible",
    });
    const unclaimed = await addPerformer(eventId, tierId, { claimed: false });

    const profiles = await getRosterProfiles(
      [pub, members, hidden, unclaimed].map((p) => p.registrationId),
      null,
    );

    expect([...profiles.keys()]).toEqual([pub.registrationId]);
    expect(profiles.get(pub.registrationId)).toEqual({
      userId: pub.userId,
      image: pub.photoUrl,
    });
  });

  it("also gives a signed-in viewer members-only profiles", async () => {
    const { eventId, tierId } = await insertFixtures();
    const members = await addPerformer(eventId, tierId, {
      profileVisibility: "members",
    });
    const hidden = await addPerformer(eventId, tierId, {
      profileVisibility: "invisible",
    });

    const profiles = await getRosterProfiles(
      [members.registrationId, hidden.registrationId],
      await insertMember(),
    );

    expect([...profiles.keys()]).toEqual([members.registrationId]);
  });

  it("returns nothing for no registrations", async () => {
    expect((await getRosterProfiles([], null)).size).toBe(0);
  });
});

describe("removeFromRoster", () => {
  it("deletes the registration and flips the linked request back to pending", async () => {
    const { eventId, tierId } = await insertFixtures();
    await addManualPerformer(
      eventId,
      tierId,
      await insertMember(),
      INFO,
      null,
      null,
    );
    const [reg] = await db
      .select()
      .from(registrations)
      .where(eq(registrations.eventId, eventId));

    const result = await removeFromRoster(reg.id);
    expect(result).toEqual({ ok: true });

    const regs = await db
      .select()
      .from(registrations)
      .where(eq(registrations.eventId, eventId));
    expect(regs).toHaveLength(0);

    const [request] = await db
      .select()
      .from(registrationRequests)
      .where(eq(registrationRequests.id, reg.requestId!));
    expect(request.status).toBe("pending");
  });

  it("is a no-op for an unknown roster entry", async () => {
    await insertFixtures();
    const result = await removeFromRoster(999999);
    expect(result).toEqual({ ok: true });
    expect(createRefund).not.toHaveBeenCalled();
  });

  it("refunds a succeeded payment and soft-cancels rather than deleting the registration", async () => {
    const { eventId, tierId } = await insertFixtures();
    await addManualPerformer(
      eventId,
      tierId,
      await insertMember(),
      INFO,
      null,
      null,
    );
    const [reg] = await db
      .select()
      .from(registrations)
      .where(eq(registrations.eventId, eventId));
    await db.insert(payments).values({
      registrationId: reg.id,
      stripePaymentIntentId: "pi_test_performer",
      amount: 500,
      status: "succeeded",
    });

    await removeFromRoster(reg.id);

    expect(createRefund).toHaveBeenCalledWith({
      payment_intent: "pi_test_performer",
      amount: 500,
    });
    // Deleting the registration would violate the payments row's foreign
    // key, since payments.registrationId has no onDelete behavior.
    const stillThere = await db.query.registrations.findFirst({
      where: eq(registrations.id, reg.id),
    });
    expect(stillThere?.status).toBe("cancelled");

    const [request] = await db
      .select()
      .from(registrationRequests)
      .where(eq(registrationRequests.id, reg.requestId!));
    expect(request.status).toBe("pending");
  });

  it("does not attempt a refund when the roster entry has no payment", async () => {
    const { eventId, tierId } = await insertFixtures();
    await addManualPerformer(
      eventId,
      tierId,
      await insertMember(),
      INFO,
      null,
      null,
    );
    const [reg] = await db
      .select()
      .from(registrations)
      .where(eq(registrations.eventId, eventId));

    await removeFromRoster(reg.id);

    expect(createRefund).not.toHaveBeenCalled();
  });
});

describe("rejectPerformerRequest", () => {
  it("deletes linked registrations and marks the request rejected", async () => {
    const { eventId, tierId } = await insertFixtures();
    await addManualPerformer(
      eventId,
      tierId,
      await insertMember(),
      INFO,
      null,
      null,
    );
    const [request] = await db
      .select()
      .from(registrationRequests)
      .where(eq(registrationRequests.eventId, eventId));

    const result = await rejectPerformerRequest(request.id);
    expect(result).toEqual({ ok: true });

    const regs = await db
      .select()
      .from(registrations)
      .where(eq(registrations.eventId, eventId));
    expect(regs).toHaveLength(0);

    const [updated] = await db
      .select()
      .from(registrationRequests)
      .where(eq(registrationRequests.id, request.id));
    expect(updated.status).toBe("rejected");
  });
});
