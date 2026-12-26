import { redirect } from "react-router";
import { assertCanOne, getAbility } from "~/lib/ability.server";
import { userContext } from "~/lib/auth-context";
import {
  listRevisions,
  restoreRevision,
  titleOrBodyChanged,
} from "~/lib/contentAdmin.server";
import { readDbContext } from "~/lib/db-context";
import { getPage } from "~/lib/pageAdmin.server";
import { getPost } from "~/lib/postAdmin.server";
import {
  collapseUnchanged,
  diffText,
  hasChanges,
  type DiffRow,
} from "~/lib/revisionDiff";
import type { RevisionType } from "~/lib/db/schema";

/**
 * What the page and post history screens share: their loaders and the restore
 * action, which differ only in which record they read and what they say. The
 * four routes (pages and posts, the list and one revision) call these.
 */

const KINDS = {
  page: { subject: "Page", path: "/admin/cms/pages" },
  post: { subject: "Post", path: "/admin/cms/posts" },
} as const;

type Context = Parameters<typeof getAbility>[0];

/** The record, if it exists and this user may edit it (history shows what editing would). */
async function loadRecord(
  context: Context,
  kind: RevisionType,
  idParam: string,
) {
  const id = Number(idParam);
  const db = context.get(readDbContext);
  const get = kind === "page" ? getPage : getPost;
  const record = Number.isInteger(id) ? await get(db, id) : undefined;
  if (!record) throw new Response("Not Found", { status: 404 });
  assertCanOne(
    await getAbility(context),
    "update",
    KINDS[kind].subject,
    record,
  );
  return { id: record.id, title: record.title, body: record.body };
}

/** A revision as a screen shows it. Never the body: the diff is computed here. */
function summary(revision: {
  id: number;
  title: string;
  createdAt: Date;
  authorName: string | null;
}) {
  return {
    id: revision.id,
    title: revision.title,
    createdAt: revision.createdAt,
    authorName: revision.authorName,
  };
}

export async function loadHistory(
  context: Context,
  kind: RevisionType,
  idParam: string,
) {
  const record = await loadRecord(context, kind, idParam);
  const revisions = await listRevisions(
    context.get(readDbContext),
    kind,
    record.id,
  );
  return {
    adminPath: KINDS[kind].path,
    record: { id: record.id, title: record.title },
    revisions: revisions.map((revision) => ({
      ...summary(revision),
      // Whether the record is as this revision left it.
      isCurrent: !titleOrBodyChanged(record, revision),
    })),
  };
}

export type RevisionComparison = "previous" | "current";

/**
 * One revision with a comparison: against the revision before it (what that
 * save changed), or against the record as it is now (what restoring it would
 * change). The first revision has nothing before it, so it compares as all
 * added.
 */
export async function loadRevision(
  context: Context,
  kind: RevisionType,
  idParam: string,
  revisionParam: string,
  compare: RevisionComparison,
) {
  const record = await loadRecord(context, kind, idParam);
  const revisions = await listRevisions(
    context.get(readDbContext),
    kind,
    record.id,
  );
  const index = revisions.findIndex((r) => String(r.id) === revisionParam);
  if (index === -1) throw new Response("Not Found", { status: 404 });
  const revision = revisions[index];
  const previous = revisions[index + 1] ?? { title: "", body: "" };

  const [before, after] =
    compare === "current" ? [record, revision] : [previous, revision];
  const lines = diffText(before.body, after.body);
  const rows: DiffRow[] = collapseUnchanged(lines);

  return {
    adminPath: KINDS[kind].path,
    record: { id: record.id, title: record.title },
    revision: summary(revision),
    compare,
    isFirst: index === revisions.length - 1,
    isCurrent: !titleOrBodyChanged(record, revision),
    titleChange:
      before.title === after.title
        ? null
        : { before: before.title, after: after.title },
    bodyChanged: hasChanges(lines),
    rows,
  };
}

export async function restoreFromRevision(
  context: Context,
  request: Request,
  kind: RevisionType,
  idParam: string,
  revisionParam: string,
) {
  const record = await loadRecord(context, kind, idParam);
  const formData = await request.formData();
  if (formData.get("_action") !== "restoreRevision") {
    throw new Response("Bad Request", { status: 400 });
  }
  const revisionId = Number(revisionParam);
  const revisions = await listRevisions(
    context.get(readDbContext),
    kind,
    record.id,
  );
  if (!revisions.some((r) => r.id === revisionId)) {
    throw new Response("Not Found", { status: 404 });
  }

  const restored = await restoreRevision(
    kind,
    record.id,
    revisionId,
    context.get(userContext)!.id,
  );
  if (!restored) return { error: "That is already the current version." };
  return redirect(`${KINDS[kind].path}/${record.id}`);
}
