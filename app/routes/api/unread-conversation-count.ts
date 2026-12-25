import { userContext } from "~/lib/auth-context";
import { getUnreadConversationCountForUser } from "~/lib/messages.server";
import { Route } from "./+types/unread-conversation-count";

export async function loader({ context }: Route.LoaderArgs) {
  const user = context.get(userContext);
  if (!user) {
    return Response.json({ count: 0 });
  }

  const count = await getUnreadConversationCountForUser(user.id);
  return Response.json({ count });
}
