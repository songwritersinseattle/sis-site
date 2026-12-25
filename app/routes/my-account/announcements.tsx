import { BannerBox } from "~/components/home/HomeBanners";
import { LocalDateTime } from "~/components/LocalDateTime";
import { getBannerHistoryForUser } from "~/lib/banners.server";
import { userContext } from "~/lib/auth-context";
import { readDbContext } from "~/lib/db-context";
import { Route } from "./+types/announcements";

export function meta() {
  return [
    { title: "Announcements – Songwriters in Seattle" },
    { name: "robots", content: "noindex" },
  ];
}

export async function loader({ context }: Route.LoaderArgs) {
  const user = context.get(userContext)!;
  const announcements = await getBannerHistoryForUser(
    context.get(readDbContext),
    user.id,
  );
  return { announcements };
}

const DATE_ONLY = { dateStyle: "medium" } as const;

export default function MyAccountAnnouncements({
  loaderData,
}: Route.ComponentProps) {
  const { announcements } = loaderData;

  return (
    <>
      <div className="prose prose-lg prose-sis-red prose-headings:font-serif mb-6">
        <h2>Announcements</h2>
        <p>
          Notices we&rsquo;ve posted on the home page, including ones you
          dismissed.
        </p>
      </div>

      {announcements.length === 0 ? (
        <p className="text-gray-500">There are no announcements yet.</p>
      ) : (
        <ul className="space-y-6">
          {announcements.map((announcement) => (
            <li key={announcement.id}>
              <p className="text-sm text-gray-600 mb-1">
                Posted{" "}
                <LocalDateTime
                  value={announcement.postedAt}
                  options={DATE_ONLY}
                />
                {" · "}
                {announcement.dismissedAt ? (
                  <>
                    You dismissed it on{" "}
                    <LocalDateTime
                      value={announcement.dismissedAt}
                      options={DATE_ONLY}
                    />
                  </>
                ) : announcement.showing ? (
                  "Showing on your home page"
                ) : (
                  "No longer showing"
                )}
              </p>
              <BannerBox banner={announcement} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
