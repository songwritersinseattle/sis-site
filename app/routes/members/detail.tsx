import { Link } from "react-router";
import { userContext } from "~/lib/auth-context";
import { getAbility } from "~/lib/ability.server";
import { readDbContext } from "~/lib/db-context";
import { getProfileLinks } from "~/lib/profileLinks.server";
import { getPublicProfile } from "~/lib/users.server";
import {
  withAttendanceHistoryRules,
  getAttendanceHistory,
} from "~/lib/events/attendance.server";
import { Box } from "~/components/ui/Box";
import { Heading2 } from "~/components/ui/Typography";
import { Markdown } from "~/components/ui/Markdown";
import { pageMeta } from "~/lib/pageMeta";
import { AttendanceHistorySection } from "./components/AttendanceHistorySection";
import { ProfileLinkList } from "./components/ProfileLinkList";
import { Route } from "./+types/detail";

export function meta({ loaderData }: Route.MetaArgs) {
  if (!loaderData) return [{ title: "Not Found" }];
  const { profile } = loaderData;
  return pageMeta({
    title: profile.name,
    path: `/members/${profile.id}`,
  });
}

export async function loader({ params, context }: Route.LoaderArgs) {
  const viewer = context.get(userContext);
  const profile = await getPublicProfile(
    params.userId,
    viewer,
    await getAbility(context),
  );
  if (!profile) throw new Response("Not Found", { status: 404 });

  // Only read once getPublicProfile has allowed this viewer to see the page.
  const links = await getProfileLinks(profile.id, context.get(readDbContext));

  // Organizers only (#477) — null, not zeroes, for everyone else, so the
  // counts never reach another member's browser.
  const db = context.get(readDbContext);
  const ability = await withAttendanceHistoryRules(
    await getAbility(context),
    viewer,
    db,
  );
  const attendanceHistory = ability.canAll("read", "AttendanceHistory")
    ? await getAttendanceHistory(profile.id, db)
    : null;

  return { profile, links, viewerId: viewer?.id ?? null, attendanceHistory };
}

export default function MemberProfile({ loaderData }: Route.ComponentProps) {
  const { profile, links, viewerId, attendanceHistory } = loaderData;
  const isSelf = viewerId === profile.id;

  return (
    <>
      <Box className="mb-6">
        <div className="flex gap-4 items-start">
          {profile.image && (
            <img
              src={profile.image}
              alt=""
              className="w-24 h-24 rounded-full object-cover shrink-0"
            />
          )}
          <div>
            <Heading2>{profile.name}</Heading2>
            {profile.bio && <Markdown content={profile.bio} className="mt-2" />}
          </div>
        </div>
      </Box>

      {links.length > 0 && (
        <section className="mb-6" aria-label="Links">
          <ProfileLinkList links={links} />
        </section>
      )}

      {attendanceHistory && (
        <AttendanceHistorySection history={attendanceHistory} />
      )}

      {isSelf ? (
        <Link to="/my-account" className="underline">
          Edit your profile
        </Link>
      ) : viewerId ? (
        <Link
          to={`/messages/new/${profile.id}`}
          className="inline-block bg-almost-black text-white rounded-full px-8 py-3 hover:bg-gray-700"
        >
          Message
        </Link>
      ) : (
        <p>
          <Link
            to={`/login?redirect=${encodeURIComponent(`/members/${profile.id}`)}`}
            className="underline"
          >
            Log in
          </Link>{" "}
          to send {profile.name} a message.
        </p>
      )}
    </>
  );
}
