import Stripe from "stripe";
import { vi } from "vitest";

// A call no test has set up fails, rather than quietly returning nothing.
const call = (name: string) =>
  vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => {
    throw new Error(`Stripe call not stubbed in this test: ${name}`);
  });

/**
 * The client ~/test/stripe's getStripeClient() returns. A test gives the calls
 * it expects a result (`stripeClient.refunds.create.mockResolvedValue(...)`);
 * resetStripe() (see vitest.setup.ts) undoes that before each test.
 */
export const stripeClient = {
  customers: { create: call("customers.create") },
  setupIntents: {
    create: call("setupIntents.create"),
    update: call("setupIntents.update"),
  },
  paymentIntents: {
    create: call("paymentIntents.create"),
    retrieve: call("paymentIntents.retrieve"),
    update: call("paymentIntents.update"),
    cancel: call("paymentIntents.cancel"),
  },
  refunds: { create: call("refunds.create") },
  // Checking a webhook's signature is local computation, so it's the real one.
  webhooks: new Stripe("sk_test_unused").webhooks,
};

/** Stands in for ~/lib/stripe.server in tests (aliased in vitest.config.ts). */
export const getStripeClient = () => stripeClient;

export function resetStripe() {
  for (const resource of Object.values(stripeClient)) {
    for (const method of Object.values(resource)) {
      if (vi.isMockFunction(method)) method.mockReset();
    }
  }
}
