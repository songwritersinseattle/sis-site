import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { db, setupDb, teardownDb, resetDb, rollbackDb } from "~/test/db";
import { stripeClient } from "~/test/stripe";
import { userContext } from "~/lib/auth-context";
import {
  eventCategories,
  events,
  payments,
  registrations,
  registrationTiers,
  user,
} from "~/lib/db/schema";
import { eventTimes } from "~/test/events";
import { loader } from "~/routes/my-account/receipt";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

/** A succeeded Stripe payment of u1's. */
async function insertPayment() {
  await db
    .insert(user)
    .values({ id: "u1", email: "u1@example.com", name: "Member" });
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Receipts", slug: "receipts" })
    .returning();
  const [tier] = await db
    .insert(registrationTiers)
    .values({
      categoryId: category.id,
      name: "Attendee",
      slug: "attendee",
      sortOrder: 0,
    })
    .returning();
  const [event] = await db
    .insert(events)
    .values({
      categoryId: category.id,
      originalDate: "2026-06-13",
      ...eventTimes({
        date: "2026-06-13",
        startTime: "19:00:00",
        endTime: "21:00:00",
      }),
    })
    .returning();
  const [registration] = await db
    .insert(registrations)
    .values({
      eventId: event.id,
      tierId: tier.id,
      userId: "u1",
      status: "confirmed",
    })
    .returning();
  const [payment] = await db
    .insert(payments)
    .values({
      registrationId: registration.id,
      stripePaymentIntentId: "pi_receipt",
      amount: 1000,
      status: "succeeded",
    })
    .returning();
  return payment.id;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeArgs(paymentId: number, userId = "u1"): any {
  return {
    request: new Request("http://localhost/my-account/payments/1/receipt"),
    params: { paymentId: String(paymentId) },
    context: new Map([[userContext, { id: userId }]]),
  };
}

function receiptAt(url: string | null) {
  stripeClient.paymentIntents.retrieve.mockResolvedValue({
    latest_charge: { receipt_url: url },
  });
}

describe("my-account/receipt loader", () => {
  it("redirects to the Stripe-hosted receipt url", async () => {
    const paymentId = await insertPayment();
    receiptAt("https://pay.stripe.com/receipts/test");

    const result = await loader(makeArgs(paymentId));

    expect(result.status).toBe(302);
    expect(result.headers.get("Location")).toBe(
      "https://pay.stripe.com/receipts/test",
    );
  });

  it("404s when there's no receipt available", async () => {
    const paymentId = await insertPayment();
    receiptAt(null);

    await expect(loader(makeArgs(paymentId))).rejects.toMatchObject({
      status: 404,
    });
  });

  it("404s for someone else's payment, without asking Stripe", async () => {
    const paymentId = await insertPayment();
    receiptAt("https://pay.stripe.com/receipts/test");

    await expect(loader(makeArgs(paymentId, "u2"))).rejects.toMatchObject({
      status: 404,
    });
    expect(stripeClient.paymentIntents.retrieve).not.toHaveBeenCalled();
  });
});
