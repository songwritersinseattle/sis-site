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
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import { createDonationIntent } from "~/lib/donations.server";
import { donations } from "~/lib/db/schema";

const createPaymentIntent = vi.fn<
  () => Promise<{ id: string; client_secret: string }>
>(async () => ({
  id: "pi_donation_1",
  client_secret: "secret_donation_1",
}));
vi.mock("~/lib/stripe.server", () => ({
  getStripeClient: () => ({
    paymentIntents: { create: createPaymentIntent },
  }),
}));

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
beforeEach(() => createPaymentIntent.mockClear());
afterEach(rollbackDb);

describe("createDonationIntent", () => {
  it("creates a Stripe PaymentIntent and records a pending donation", async () => {
    const result = await createDonationIntent(2500, "donor@example.com");

    expect(result).toEqual({ ok: true, clientSecret: "secret_donation_1" });
    expect(createPaymentIntent).toHaveBeenCalledWith({
      amount: 2500,
      currency: "usd",
      receipt_email: "donor@example.com",
      metadata: { donation: "true" },
    });

    const donation = await db.query.donations.findFirst({
      where: eq(donations.stripePaymentIntentId, "pi_donation_1"),
    });
    expect(donation).toMatchObject({
      amount: 2500,
      currency: "usd",
      status: "pending",
      donorEmail: "donor@example.com",
    });
  });

  it("rejects a non-positive amount without calling Stripe", async () => {
    const result = await createDonationIntent(0, "donor@example.com");

    expect(result).toEqual({ error: "Enter a valid donation amount." });
    expect(createPaymentIntent).not.toHaveBeenCalled();
  });

  it("rejects a non-integer amount without calling Stripe", async () => {
    const result = await createDonationIntent(25.5, "donor@example.com");

    expect(result).toEqual({ error: "Enter a valid donation amount." });
    expect(createPaymentIntent).not.toHaveBeenCalled();
  });

  it("surfaces a Stripe error instead of recording a donation", async () => {
    createPaymentIntent.mockRejectedValueOnce(new Error("Amount too small"));

    const result = await createDonationIntent(50, "donor@example.com");

    expect(result).toEqual({ error: "Amount too small" });
    const allDonations = await db.query.donations.findMany();
    expect(allDonations).toEqual([]);
  });
});
