import { useState } from "react";
import { useFetcher } from "react-router";
import { Breadcrumbs } from "~/components/ui/Breadcrumbs";
import { Button } from "~/components/ui/Button";
import { ConfirmDialog } from "~/components/ui/ConfirmDialog";
import { TextLink } from "~/components/ui/TextLink";
import type { loadRevision } from "~/routes/admin/revisions.server";
import { RevisionDiff } from "./RevisionDiff";
import { REVISION_TIME_FORMAT, savedBy } from "./RevisionHistory";

type Props = {
  noun: "page" | "post";
  data: Awaited<ReturnType<typeof loadRevision>>;
};

/**
 * One saved version: what that save changed, or (the other tab) what
 * restoring it would change now, and the button that restores it. Restoring
 * saves the old title and body as a new version, so nothing is lost.
 */
export function RevisionView({ noun, data }: Props) {
  const {
    adminPath,
    record,
    revision,
    compare,
    isFirst,
    isCurrent,
    titleChange,
    bodyChanged,
    rows,
  } = data;
  const base = `${adminPath}/${record.id}/history/${revision.id}`;
  const fetcher = useFetcher<{ error?: string }>();
  const [confirming, setConfirming] = useState(false);
  const when = REVISION_TIME_FORMAT.format(new Date(revision.createdAt));

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[
          { label: "Admin", to: "/admin" },
          { label: noun === "page" ? "Pages" : "Posts", to: adminPath },
          { label: record.title, to: `${adminPath}/${record.id}` },
          { label: "History", to: `${adminPath}/${record.id}/history` },
          { label: when },
        ]}
      />
      <div className="space-y-1">
        <h2 className="font-serif text-2xl font-bold">{when}</h2>
        <p className="text-sm text-gray-600">
          Saved by {savedBy(revision.authorName)}
          {isCurrent && " · This is the current version"}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <nav aria-label="What to compare" className="flex gap-4 text-sm">
          {compare === "previous" ? (
            <strong>
              {isFirst ? "What this version has" : "What this save changed"}
            </strong>
          ) : (
            <TextLink to={base}>
              {isFirst ? "What this version has" : "What this save changed"}
            </TextLink>
          )}
          {compare === "current" ? (
            <strong>What restoring it would change</strong>
          ) : (
            <TextLink to={`${base}?compare=current`}>
              What restoring it would change
            </TextLink>
          )}
        </nav>
        {!isCurrent && (
          <Button type="button" onClick={() => setConfirming(true)}>
            Restore this version
          </Button>
        )}
      </div>
      {fetcher.data?.error && (
        <p role="alert" className="text-red-700 text-sm">
          {fetcher.data.error}
        </p>
      )}

      {titleChange && (
        <div className="space-y-1">
          <h3 className="font-bold">Title</h3>
          <p className="bg-red-100 px-3 py-1">
            <span className="sr-only">Removed: </span>
            {titleChange.before || "(none)"}
          </p>
          <p className="bg-green-100 px-3 py-1">
            <span className="sr-only">Added: </span>
            {titleChange.after}
          </p>
        </div>
      )}

      <div className="space-y-1">
        <h3 className="font-bold">Body</h3>
        {bodyChanged ? (
          <RevisionDiff rows={rows} />
        ) : (
          <p className="text-gray-600">
            {compare === "current"
              ? "The body is the same as it is now."
              : "The body didn't change."}
          </p>
        )}
      </div>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Restore this version?"
        description={
          <>
            The {noun}&rsquo;s title and body will go back to how they were on{" "}
            {when}. That is saved as a new version, so you can undo it from the
            history. Nothing else about the {noun} changes.
          </>
        }
        confirmLabel="Restore"
        onConfirm={async () => {
          await fetcher.submit(
            { _action: "restoreRevision" },
            { method: "post" },
          );
        }}
      />
    </div>
  );
}
