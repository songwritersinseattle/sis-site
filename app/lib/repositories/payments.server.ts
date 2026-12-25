import { and, desc, eq, exists, sql } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import { payments, registrations } from "~/lib/db/schema";

type PaymentValues = typeof payments.$inferInsert;

/** Any one of the registration's payments; use when there is at most one. */
export async function findPaymentOfRegistration(
  db: ReadDb,
  registrationId: number,
) {
  return db.query.payments.findFirst({
    where: eq(payments.registrationId, registrationId),
  });
}

/** The registration's most recently inserted payment. */
export async function findLatestPaymentOfRegistration(
  db: ReadDb,
  registrationId: number,
) {
  return db.query.payments.findFirst({
    where: eq(payments.registrationId, registrationId),
    orderBy: desc(payments.id),
  });
}

/** The registration's payment with the newest `createdAt`. */
export async function findNewestPaymentOfRegistration(
  db: ReadDb,
  registrationId: number,
) {
  return db.query.payments.findFirst({
    where: eq(payments.registrationId, registrationId),
    orderBy: desc(payments.createdAt),
  });
}

export async function findSucceededPaymentOfRegistration(
  db: ReadDb,
  registrationId: number,
) {
  return db.query.payments.findFirst({
    where: and(
      eq(payments.registrationId, registrationId),
      eq(payments.status, "succeeded"),
    ),
  });
}

export async function findPaymentByIntent(db: ReadDb, paymentIntentId: string) {
  return db.query.payments.findFirst({
    where: eq(payments.stripePaymentIntentId, paymentIntentId),
  });
}

/** The payment with its registration's user, to check who owns it. */
export async function findPaymentWithOwner(db: ReadDb, id: number) {
  return db.query.payments.findFirst({
    with: { registration: { columns: { userId: true } } },
    where: eq(payments.id, id),
  });
}

/** A user's payments, newest first, each with its tier and event. */
export async function listPaymentsOfUserWithEvents(db: ReadDb, userId: string) {
  return db.query.payments.findMany({
    columns: {
      id: true,
      amount: true,
      currency: true,
      status: true,
      method: true,
      refundedAmount: true,
      createdAt: true,
    },
    with: {
      registration: {
        with: {
          tier: { columns: { name: true } },
          event: { with: { series: true } },
        },
      },
    },
    where: (payment) =>
      exists(
        db
          .select({ one: sql`1` })
          .from(registrations)
          .where(
            and(
              eq(registrations.id, payment.registrationId),
              eq(registrations.userId, userId),
            ),
          ),
      ),
    // id tiebreaker: createdAt alone can tie under Postgres.
    orderBy: [desc(payments.createdAt), desc(payments.id)],
  });
}

export async function insertPayment(db: DbOrTx, values: PaymentValues) {
  await db.insert(payments).values(values);
}

export async function updatePayment(
  db: DbOrTx,
  id: number,
  values: Partial<PaymentValues>,
) {
  await db.update(payments).set(values).where(eq(payments.id, id));
}

export async function updatePaymentByIntent(
  db: DbOrTx,
  paymentIntentId: string,
  values: Partial<PaymentValues>,
) {
  await db
    .update(payments)
    .set(values)
    .where(eq(payments.stripePaymentIntentId, paymentIntentId));
}

export async function deletePayment(db: DbOrTx, id: number) {
  await db.delete(payments).where(eq(payments.id, id));
}
