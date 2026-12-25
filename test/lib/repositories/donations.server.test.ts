import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import { donations } from "~/lib/db/schema";
import {
  insertDonation,
  updateDonationByIntent,
} from "~/lib/repositories/donations.server";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

describe("donations repository", () => {
  it("updates only the donation with that payment intent", async () => {
    for (const stripePaymentIntentId of ["pi_1", "pi_2"]) {
      await insertDonation(db, {
        stripePaymentIntentId,
        amount: 500,
        currency: "usd",
        status: "pending",
      });
    }

    await updateDonationByIntent(db, "pi_1", { status: "succeeded" });

    const rows = await db.select().from(donations);
    expect(
      Object.fromEntries(rows.map((r) => [r.stripePaymentIntentId, r.status])),
    ).toEqual({ pi_1: "succeeded", pi_2: "pending" });
  });
});
