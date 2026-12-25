import { Link } from "react-router";
import { PersonAvatar } from "~/components/events/PersonAvatar";
import { TextAnchor } from "~/components/ui/TextAnchor";
import { displayHost } from "~/lib/events/registrationInfo";
import { Heading2 } from "~/components/ui/Typography";

export type Performer = {
  id: number;
  name: string;
  // The performer's own link from their application (already normalized),
  // if they gave a usable one.
  url: string | null;
  // Present only when the performer's member profile is visible to this
  // viewer — an absent profile means no link and no avatar photo.
  profile: { userId: string; image: string | null } | null;
};

function PerformerEntry({ performer }: { performer: Performer }) {
  const { name, url, profile } = performer;
  const avatar = <PersonAvatar name={name} image={profile?.image ?? null} />;

  return (
    <div className="flex items-center gap-2">
      {profile ? (
        <Link
          to={`/members/${profile.userId}`}
          aria-label={`${name}'s profile`}
          className="shrink-0"
        >
          {avatar}
        </Link>
      ) : (
        avatar
      )}
      {profile ? (
        <Link to={`/members/${profile.userId}`} className="hover:underline">
          {name}
        </Link>
      ) : (
        <span>{name}</span>
      )}
      {url && (
        <TextAnchor
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          size="sm"
        >
          {displayHost(url)}
        </TextAnchor>
      )}
    </div>
  );
}

export function PerformingSection({ performers }: { performers: Performer[] }) {
  if (performers.length === 0) return null;

  return (
    <div>
      <Heading2 className="mb-3">Performing</Heading2>
      <ul className="space-y-2">
        {performers.map((performer) => (
          <li key={performer.id}>
            <PerformerEntry performer={performer} />
          </li>
        ))}
      </ul>
    </div>
  );
}
