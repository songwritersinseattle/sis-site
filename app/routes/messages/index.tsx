import { requireAuthMiddleware } from "~/lib/auth-middleware";
import { userContext } from "~/lib/auth-context";
import { getConversationsForUser } from "~/lib/messages.server";
import { Heading1 } from "~/components/ui/Typography";
import { ConversationRow } from "./components/ConversationRow";
import { Route } from "./+types/index";

export const middleware = [requireAuthMiddleware];

export function meta() {
  return [
    { title: "Messages – Songwriters in Seattle" },
    { name: "robots", content: "noindex" },
  ];
}

export async function loader({ context }: Route.LoaderArgs) {
  const user = context.get(userContext)!;
  const conversations = await getConversationsForUser(user.id);
  return { conversations };
}

export default function MessagesInbox({ loaderData }: Route.ComponentProps) {
  const { conversations } = loaderData;

  return (
    <>
      <Heading1 className="mb-4">Messages</Heading1>
      {conversations.length === 0 ? (
        <p>You don&rsquo;t have any conversations yet.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {conversations.map((conversation) => (
            <li key={conversation.conversationId}>
              <ConversationRow conversation={conversation} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
