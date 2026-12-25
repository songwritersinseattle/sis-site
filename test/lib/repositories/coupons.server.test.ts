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
import * as repo from "~/lib/repositories/coupons.server";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

const insert = (code: string, createdAt: string) =>
  repo.insertCoupon(db, {
    code,
    discountType: "percent",
    discountValue: 50,
    createdAt: new Date(createdAt),
  });

describe("coupons repository", () => {
  it("finds by id and code, and lists newest first", async () => {
    const old = await insert("OLD", "2029-01-01T00:00:00Z");
    await insert("NEW", "2030-01-01T00:00:00Z");

    expect((await repo.findCouponById(db, old.id))?.code).toBe("OLD");
    expect((await repo.findCouponByCode(db, "OLD"))?.id).toBe(old.id);
    expect(await repo.findCouponByCode(db, "NOPE")).toBeUndefined();
    expect((await repo.listCoupons(db)).map((c) => c.code)).toEqual([
      "NEW",
      "OLD",
    ]);
  });

  it("updates and deletes one coupon", async () => {
    const a = await insert("A", "2030-01-01T00:00:00Z");
    const b = await insert("B", "2030-01-01T00:00:00Z");

    await repo.updateCoupon(db, a.id, { discountValue: 25 });
    expect((await repo.findCouponById(db, a.id))?.discountValue).toBe(25);
    expect((await repo.findCouponById(db, b.id))?.discountValue).toBe(50);

    await repo.deleteCoupon(db, a.id);
    expect(await repo.findCouponById(db, a.id)).toBeUndefined();
    expect(await repo.findCouponById(db, b.id)).toBeDefined();
  });
});
