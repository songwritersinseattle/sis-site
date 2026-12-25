import { vi, describe, it, expect } from "vitest";
import { userContext } from "~/lib/auth-context";
import { defineAbilitiesFor, type AppAbility } from "~/lib/abilities";
import { loader } from "~/routes/my-account/receipt";

vi.mock("react-router", () => ({
  redirect: (url: string) =>
    new Response(null, { status: 302, headers: { Location: url } }),
  // auth-context.ts calls this at module load time to mint userContext /
  // sessionContext keys — a plain object is all a test needs it to be.
  createContext: () => ({}),
}));

const getReceiptUrlForPayment =
  vi.fn<(paymentId: number, ability: AppAbility) => Promise<string | null>>();
vi.mock("~/lib/events/payments.server", () => ({
  getReceiptUrlForPayment: (paymentId: number, ability: AppAbility) =>
    getReceiptUrlForPayment(paymentId, ability),
}));

// The real getAbility reads the database; the rules for a signed-in user's own
// things don't need it.
vi.mock("~/lib/ability.server", () => ({
  getAbility: async (context: Map<unknown, { id: string }>) =>
    defineAbilitiesFor(context.get(userContext)),
}));

import { beforeEach } from "vitest";

beforeEach(() => getReceiptUrlForPayment.mockReset());

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeArgs(paymentId: string, userId = "u1"): any {
  const context = new Map();
  context.set(userContext, { id: userId });
  return {
    request: new Request("http://localhost/my-account/payments/1/receipt"),
    params: { paymentId },
    context,
  };
}

describe("my-account/receipt loader", () => {
  it("redirects to the Stripe-hosted receipt url", async () => {
    getReceiptUrlForPayment.mockResolvedValueOnce(
      "https://pay.stripe.com/receipts/test",
    );

    const result = await loader(makeArgs("1"));

    expect(result.status).toBe(302);
    expect(result.headers.get("Location")).toBe(
      "https://pay.stripe.com/receipts/test",
    );
    const [paymentId, ability] = getReceiptUrlForPayment.mock.calls[0];
    expect(paymentId).toBe(1);
    // Asked on behalf of the signed-in member: it can read their own payment
    // and no one else's.
    expect(ability.canOne("read", "Payment", { userId: "u1" })).toBe(true);
    expect(ability.canOne("read", "Payment", { userId: "u2" })).toBe(false);
  });

  it("404s when there's no receipt available", async () => {
    getReceiptUrlForPayment.mockResolvedValueOnce(null);

    await expect(loader(makeArgs("1"))).rejects.toMatchObject({
      status: 404,
    });
  });
});
