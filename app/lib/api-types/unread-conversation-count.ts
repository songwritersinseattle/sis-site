import { z } from "zod";

export const UnreadConversationCountResponse = z.object({
  count: z.number(),
});
