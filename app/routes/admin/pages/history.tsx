import { RevisionHistory } from "~/components/admin/RevisionHistory";
import { loadHistory } from "../revisions.server";
import { Route } from "./+types/history";

export async function loader({ params, context }: Route.LoaderArgs) {
  return loadHistory(context, "page", params.pageId);
}

export default function AdminPageHistory({ loaderData }: Route.ComponentProps) {
  return <RevisionHistory noun="page" data={loaderData} />;
}
