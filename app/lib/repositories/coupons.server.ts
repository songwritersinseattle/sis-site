import { desc, eq } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import { coupons } from "~/lib/db/schema";

type CouponValues = typeof coupons.$inferInsert;

export async function findCouponById(db: ReadDb, id: number) {
  return db.query.coupons.findFirst({ where: eq(coupons.id, id) });
}

/** The code must already be normalized the way codes are stored. */
export async function findCouponByCode(db: ReadDb, code: string) {
  return db.query.coupons.findFirst({ where: eq(coupons.code, code) });
}

/** Every coupon, newest first. */
export async function listCoupons(db: ReadDb) {
  return db.select().from(coupons).orderBy(desc(coupons.createdAt));
}

export async function insertCoupon(db: DbOrTx, values: CouponValues) {
  const [coupon] = await db
    .insert(coupons)
    .values(values)
    .returning({ id: coupons.id });
  return coupon;
}

export async function updateCoupon(
  db: DbOrTx,
  id: number,
  values: Partial<CouponValues>,
) {
  await db.update(coupons).set(values).where(eq(coupons.id, id));
}

export async function deleteCoupon(db: DbOrTx, id: number) {
  await db.delete(coupons).where(eq(coupons.id, id));
}
