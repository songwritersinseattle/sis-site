import { describe, it, expect, beforeEach, vi } from "vitest";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import { beforeAll, afterAll, afterEach } from "vitest";
import { donations } from "~/lib/db/schema";
import { eq } from "drizzle-orm";
import { env } from "~/lib/env";

const createPaymentIntent = vi.fn<
  () => Promise<{ id: string; client_secret: string }>
>(async () => ({
  id: "pi_donation_route_1",
  client_secret: "secret_donation_route_1",
}));
vi.mock("~/lib/stripe.server", () => ({
  getStripeClient: () => ({
    paymentIntents: { create: createPaymentIntent },
  }),
}));

// ── imports after mocks ───────────────────────────────────────────────────────

import { loader, action } from "~/routes/donations";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
beforeEach(() => {
  createPaymentIntent.mockClear();
  env.STRIPE_PUBLISHABLE_KEY = "pk_test_dummy";
});
afterEach(rollbackDb);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeArgs(): any {
  return {
    request: new Request("http://localhost/donations"),
    params: {},
    context: new Map(),
  };
}

function makePostRequest(fields: Record<string, string>): Request {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    formData.set(key, value);
  }
  return new Request("http://localhost/donations", {
    method: "POST",
    body: formData,
  });
}

describe("donations loader", () => {
  it("returns the configured Stripe publishable key", async () => {
    const result = await loader(makeArgs());
    expect(result).toEqual({ stripePublishableKey: "pk_test_dummy" });
  });

  it("returns an empty string when Stripe isn't configured", async () => {
    env.STRIPE_PUBLISHABLE_KEY = undefined;
    const result = await loader(makeArgs());
    expect(result).toEqual({ stripePublishableKey: "" });
  });
});

describe("donations action", () => {
  it("creates a donation PaymentIntent and returns its client secret", async () => {
    const result = await action({
      request: makePostRequest({ amount: "2500", email: "donor@example.com" }),
      params: {},
      context: new Map(),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    expect(result).toEqual({ clientSecret: "secret_donation_route_1" });
    const donation = await db.query.donations.findFirst({
      where: eq(donations.stripePaymentIntentId, "pi_donation_route_1"),
    });
    expect(donation).toMatchObject({
      amount: 2500,
      donorEmail: "donor@example.com",
    });
  });

  it("returns an error instead of throwing for an invalid amount", async () => {
    const result = await action({
      request: makePostRequest({ amount: "0", email: "donor@example.com" }),
      params: {},
      context: new Map(),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    expect(result).toEqual({ error: "Enter a valid donation amount." });
    expect(createPaymentIntent).not.toHaveBeenCalled();
  });
});
