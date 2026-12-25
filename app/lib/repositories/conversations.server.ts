import { eq, inArray } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import { classifiedAds, conversations } from "~/lib/db/schema";

export async function findConversationWithAd(db: ReadDb, id: number) {
  return db.query.conversations.findFirst({
    where: eq(conversations.id, id),
    with: {
      classifiedAd: {
        with: { category: { columns: { name: true } } },
      },
    },
  });
}

/** The ad each of these conversations is about, for those that have one. */
export async function listAdsOfConversations(db: ReadDb, ids: number[]) {
  return db
    .select({
      conversationId: conversations.id,
      adId: classifiedAds.id,
      title: classifiedAds.title,
    })
    .from(conversations)
    .innerJoin(
      classifiedAds,
      eq(classifiedAds.id, conversations.classifiedAdId),
    )
    .where(inArray(conversations.id, ids));
}

export async function insertConversation(
  db: DbOrTx,
  values: typeof conversations.$inferInsert,
) {
  const [conversation] = await db
    .insert(conversations)
    .values(values)
    .returning({ id: conversations.id });
  return conversation;
}
