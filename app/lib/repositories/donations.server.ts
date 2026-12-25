import { eq } from "drizzle-orm";
import type { DbOrTx } from "~/lib/db";
import { donations } from "~/lib/db/schema";

type DonationValues = typeof donations.$inferInsert;

export async function insertDonation(db: DbOrTx, values: DonationValues) {
  await db.insert(donations).values(values);
}

export async function updateDonationByIntent(
  db: DbOrTx,
  paymentIntentId: string,
  values: Partial<DonationValues>,
) {
  await db
    .update(donations)
    .set(values)
    .where(eq(donations.stripePaymentIntentId, paymentIntentId));
}
