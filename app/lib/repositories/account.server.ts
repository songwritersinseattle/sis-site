import { eq } from "drizzle-orm";
import type { ReadDb } from "~/lib/db";
import { account } from "~/lib/db/schema";

export async function listAccountsOfUser(db: ReadDb, userId: string) {
  return db.query.account.findMany({
    where: eq(account.userId, userId),
  });
}
