import { Breadcrumbs } from "~/components/ui/Breadcrumbs";
import { TextLink } from "~/components/ui/TextLink";
import type { loadHistory } from "~/routes/admin/revisions.server";

export const REVISION_TIME_FORMAT = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Los_Angeles",
});

/** Who saved a revision. Not recorded for the import, or once the member is gone. */
export function savedBy(authorName: string | null) {
  return authorName ?? "Not recorded (imported, or a member who is gone)";
}

type Props = {
  /** "page" or "post", and the section it is in. */
  noun: "page" | "post";
  data: Awaited<ReturnType<typeof loadHistory>>;
};

/**
 * Every saved version of a page or post, newest first, each linking to what
 * it changed. A version is saved when a title or body changes, so edits to
 * other settings aren't listed.
 */
export function RevisionHistory({ noun, data }: Props) {
  const { adminPath, record, revisions } = data;
  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[
          { label: "Admin", to: "/admin" },
          { label: noun === "page" ? "Pages" : "Posts", to: adminPath },
          { label: record.title, to: `${adminPath}/${record.id}` },
          { label: "History" },
        ]}
      />
      <div className="space-y-1">
        <h2 className="font-serif text-2xl font-bold">History</h2>
        <p className="text-sm text-gray-600">
          Every version of {record.title}, newest first. A new one is saved
          whenever the title or body changes.
        </p>
      </div>

      {revisions.length === 0 ? (
        <p className="text-gray-600">No versions have been saved.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b-2 border-black text-left">
                <th className="pb-2 pr-4">Saved</th>
                <th className="pb-2 pr-4">By</th>
                <th className="pb-2 pr-4">Title</th>
                <th className="pb-2">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {revisions.map((revision) => (
                <tr key={revision.id} className="border-b border-gray-200">
                  <td className="py-2 pr-4 text-sm">
                    {REVISION_TIME_FORMAT.format(new Date(revision.createdAt))}
                    {revision.isCurrent && (
                      <span className="ml-2 font-bold">Current</span>
                    )}
                  </td>
                  <td className="py-2 pr-4 text-sm">
                    {savedBy(revision.authorName)}
                  </td>
                  <td className="py-2 pr-4">{revision.title}</td>
                  <td className="py-2">
                    <TextLink
                      to={`${adminPath}/${record.id}/history/${revision.id}`}
                    >
                      View changes
                    </TextLink>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
