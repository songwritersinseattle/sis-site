import { GlobeIcon, LinkedInLogoIcon } from "@radix-ui/react-icons";
import {
  siApplemusic,
  siAudiomack,
  siBandcamp,
  siBluesky,
  siFacebook,
  siInstagram,
  siKofi,
  siLinktree,
  siMastodon,
  siMixcloud,
  siPatreon,
  siReverbnation,
  siSoundcloud,
  siSpotify,
  siSubstack,
  siThreads,
  siTidal,
  siTiktok,
  siTwitch,
  siX,
  siYoutube,
  type SimpleIcon,
} from "simple-icons";
import type { ProfileLinkPlatform } from "~/lib/profileLinks";

// Simple Icons doesn't carry LinkedIn, and "website" is no brand at all;
// those two come from Radix.
const BRAND_ICONS: Record<
  Exclude<ProfileLinkPlatform, "website" | "linkedin">,
  SimpleIcon
> = {
  appleMusic: siApplemusic,
  audiomack: siAudiomack,
  bandcamp: siBandcamp,
  bluesky: siBluesky,
  facebook: siFacebook,
  instagram: siInstagram,
  kofi: siKofi,
  linktree: siLinktree,
  mastodon: siMastodon,
  mixcloud: siMixcloud,
  patreon: siPatreon,
  reverbnation: siReverbnation,
  soundcloud: siSoundcloud,
  spotify: siSpotify,
  substack: siSubstack,
  threads: siThreads,
  tidal: siTidal,
  tiktok: siTiktok,
  twitch: siTwitch,
  x: siX,
  youtube: siYoutube,
};

/** A platform's logo, in the surrounding text color. Decorative only. */
export function ProfileLinkIcon({
  platform,
}: {
  platform: ProfileLinkPlatform;
}) {
  const className = "w-5 h-5 shrink-0";
  if (platform === "website") {
    return <GlobeIcon className={className} aria-hidden />;
  }
  if (platform === "linkedin") {
    return <LinkedInLogoIcon className={className} aria-hidden />;
  }
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden
    >
      <path d={BRAND_ICONS[platform].path} />
    </svg>
  );
}
