import { eq } from "drizzle-orm";
import type { ReadDb } from "~/lib/db";
import { passkey } from "~/lib/db/schema";

export async function findPasskeyOfUser(db: ReadDb, userId: string) {
  return db.query.passkey.findFirst({
    where: eq(passkey.userId, userId),
  });
}
