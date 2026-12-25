import { db } from "~/test/db";
import { user } from "~/lib/db/schema";
import { insertAd } from "~/lib/repositories/classifiedAds.server";
import { insertCategory } from "~/lib/repositories/classifiedCategories.server";
import { insertConversation } from "~/lib/repositories/conversations.server";
import { insertParticipants } from "~/lib/repositories/conversationParticipants.server";
import { insertMessage } from "~/lib/repositories/messages.server";

export const addUsers = (...ids: string[]) =>
  db
    .insert(user)
    .values(ids.map((id) => ({ id, name: id, email: `${id}@example.com` })));

/** ann's open ad, and a conversation where bob asked ann about it. */
export async function seedMessaging() {
  await addUsers("ann", "bob");
  const category = await insertCategory(db, {
    name: "Test gear",
    sortOrder: 100,
  });
  const ad = await insertAd(db, {
    posterId: "ann",
    categoryId: category.id,
    title: "Amp",
    description: "Loud",
    expiresAt: new Date("2030-02-01T00:00:00Z"),
  });
  const conversation = await insertConversation(db, { classifiedAdId: ad.id });
  const participants = await insertParticipants(db, [
    { conversationId: conversation.id, userId: "ann" },
    { conversationId: conversation.id, userId: "bob" },
  ]);
  const participantOf = (userId: string) =>
    participants.find((p) => p.userId === userId)!.id;
  const message = await insertMessage(db, {
    senderParticipantId: participantOf("bob"),
    body: "Still for sale?",
  });
  return {
    categoryId: category.id,
    adId: ad.id,
    conversationId: conversation.id,
    annId: participantOf("ann"),
    bobId: participantOf("bob"),
    messageId: message.id,
  };
}
