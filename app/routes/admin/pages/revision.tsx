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
    "page",
    params.pageId,
    params.revisionId,
    compare,
  );
}

export async function action({ params, request, context }: Route.ActionArgs) {
  return restoreFromRevision(
    context,
    request,
    "page",
    params.pageId,
    params.revisionId,
  );
}

export default function AdminPageRevision({
  loaderData,
}: Route.ComponentProps) {
  return <RevisionView noun="page" data={loaderData} />;
}
