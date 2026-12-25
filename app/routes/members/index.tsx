import { getUserPhotoUrls } from "~/lib/userPhotos.server";
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { Link } from "react-router";
import { PersonIcon } from "@radix-ui/react-icons";
import { userContext } from "~/lib/auth-context";
import { readDbContext } from "~/lib/db-context";
import { user } from "~/lib/db/schema";
import { pageMeta } from "~/lib/pageMeta";
import { Route } from "./+types/index";
import {
  claimedUserCondition,
  countUsersWhere,
  listUserNamesWhere,
} from "~/lib/repositories/user.server";

const MEMBERS_PER_PAGE = 24;

/**
 * Member directory (#335) — the only way to reach a member's profile page
 * (and from there, message them, #196) is otherwise typing /members/:userId
 * directly, since nothing else in the app links to it.
 *
 * Filters the same way getPublicProfile does for a single profile: "public"
 * is listed for anyone, "members" only once signed in, "invisible" never —
 * except this page never applies getPublicProfile's admin/self override,
 * since a listing is a stronger, more discoverable form of exposure than a
 * single already-known profile URL, and "invisible" should mean invisible
 * here even to admins browsing the directory (they have the dedicated
 * admin/users page for that).
 *
 * Also excludes unclaimed placeholder accounts (claimedUserCondition) —
 * created for legacy guest registrations and not yet signed into by anyone —
 * and deactivated (banned) accounts, same as announce-event.ts
 * and admin/users.tsx's "Active" filter — a suspended member shouldn't be
 * discoverable to message even if their profileVisibility would otherwise
 * allow it.
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const db = context.get(readDbContext);
  const viewer = context.get(userContext);
  const visibleTo = viewer
    ? (["public", "members"] as const)
    : (["public"] as const);
  const whereClause = and(
    inArray(user.profileVisibility, visibleTo),
    or(isNull(user.banned), eq(user.banned, false)),
    claimedUserCondition(db),
  );

  const url = new URL(request.url);
  const page = Math.max(1, parseInt(url.searchParams.get("page") ?? "1", 10));

  const total = await countUsersWhere(db, whereClause);
  const totalPages = Math.max(1, Math.ceil(total / MEMBERS_PER_PAGE));
  const currentPage = Math.min(page, totalPages);

  const members = await listUserNamesWhere(db, whereClause, {
    limit: MEMBERS_PER_PAGE,
    offset: (currentPage - 1) * MEMBERS_PER_PAGE,
  });

  const photos = await getUserPhotoUrls(
    members.map((member) => member.id),
    db,
  );

  return {
    members: members.map((member) => ({
      ...member,
      image: photos.get(member.id) ?? null,
    })),
    currentPage,
    totalPages,
    hasNext: currentPage < totalPages,
    hasPrev: currentPage > 1,
  };
}

export function meta(_args: Route.MetaArgs) {
  return pageMeta({ title: "Members", path: "/members" });
}

export default function MembersIndex({ loaderData }: Route.ComponentProps) {
  const { members, currentPage, totalPages, hasNext, hasPrev } = loaderData;

  return (
    <div className="space-y-6">
      <h1 className="font-serif text-3xl font-bold">Members</h1>

      {members.length === 0 ? (
        <p className="text-gray-500">No members to show.</p>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
          {members.map((member) => (
            <Link
              key={member.id}
              to={`/members/${member.id}`}
              className="flex flex-col items-center text-center gap-2 hover:opacity-80"
            >
              {member.image ? (
                <img
                  src={member.image}
                  alt=""
                  className="w-16 h-16 rounded-full object-cover"
                />
              ) : (
                <div className="w-16 h-16 rounded-full bg-gray-200 flex items-center justify-center">
                  <PersonIcon className="w-8 h-8 text-gray-400" />
                </div>
              )}
              <span className="text-sm">{member.name}</span>
            </Link>
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex justify-between items-center pt-4">
          <div>
            {hasPrev && (
              <Link
                to={`/members?page=${currentPage - 1}`}
                className="px-4 py-2 bg-sis-red text-white rounded hover:bg-opacity-90"
              >
                ← Previous
              </Link>
            )}
          </div>
          <div className="text-center">
            Page {currentPage} of {totalPages}
          </div>
          <div>
            {hasNext && (
              <Link
                to={`/members?page=${currentPage + 1}`}
                className="px-4 py-2 bg-sis-red text-white rounded hover:bg-opacity-90"
              >
                Next →
              </Link>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
