import type { DbOrTx } from "~/lib/db";
import { seriesScheduleHistory } from "~/lib/db/schema";

export async function insertScheduleHistory(
  db: DbOrTx,
  values: typeof seriesScheduleHistory.$inferInsert,
) {
  await db.insert(seriesScheduleHistory).values(values);
}
