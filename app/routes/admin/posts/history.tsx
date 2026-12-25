import { RevisionHistory } from "~/components/admin/RevisionHistory";
import { loadHistory } from "../revisions.server";
import { Route } from "./+types/history";

export async function loader({ params, context }: Route.LoaderArgs) {
  return loadHistory(context, "post", params.postId);
}

export default function AdminPostHistory({ loaderData }: Route.ComponentProps) {
  return <RevisionHistory noun="post" data={loaderData} />;
}
