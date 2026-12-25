import { RevisionView } from "~/components/admin/RevisionView";
import { loadRevision, restoreFromRevision } from "../revisions.server";
import { Route } from "./+types/revision";

export async function loader({ params, request, context }: Route.LoaderArgs) {
  const compare =
    new URL(request.url).searchParams.get("compare") === "current"
      ? "current"
      : "previous";
  return loadRevision(
    context,
    "post",
    params.postId,
    params.revisionId,
    compare,
  );
}

export async function action({ params, request, context }: Route.ActionArgs) {
  return restoreFromRevision(
    context,
    request,
    "post",
    params.postId,
    params.revisionId,
  );
}

export default function AdminPostRevision({
  loaderData,
}: Route.ComponentProps) {
  return <RevisionView noun="post" data={loaderData} />;
}
