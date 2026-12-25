import { ProfileLinkIcon } from "~/components/profile/ProfileLinkIcon";
import {
  platformForUrl,
  profileLinkText,
  type ProfileLink,
} from "~/lib/profileLinks";

/** The links on a member's profile page. */
export function ProfileLinkList({ links }: { links: ProfileLink[] }) {
  return (
    <ul className="list-none p-0 flex flex-wrap gap-3">
      {links.map((link, i) => (
        <li key={i}>
          <a
            href={link.url}
            target="_blank"
            // Member-supplied addresses: don't lend them search ranking.
            rel="me nofollow ugc noopener noreferrer"
            className="flex items-center gap-2 border-2 border-black bg-white px-3 py-2 hover:bg-gray-100 break-all"
          >
            <ProfileLinkIcon platform={platformForUrl(link.url)} />
            {profileLinkText(link)}
          </a>
        </li>
      ))}
    </ul>
  );
}
