// Profile link definitions shared by the editor, the profile page and the
// server. Kept free of server imports so route components can use it.
import { z } from "zod";
import { displayHost, normalizeWebUrl } from "~/lib/events/registrationInfo";
import { jsonCodec } from "~/lib/zod-utils";

type PlatformDefinition = {
  name: string;
  /** Hostnames (and their subdomains) that mark a link as this platform's. */
  domains: readonly string[];
};

/**
 * The sites a profile link is recognized as, by its address; "website" is
 * everything else. Adding one also needs an icon in
 * ~/components/profile/ProfileLinkIcon.
 */
export const PROFILE_LINK_PLATFORMS = {
  website: {
    name: "Website",
    domains: [],
  },
  bandcamp: {
    name: "Bandcamp",
    domains: ["bandcamp.com"],
  },
  soundcloud: {
    name: "SoundCloud",
    domains: ["soundcloud.com"],
  },
  spotify: {
    name: "Spotify",
    domains: ["spotify.com", "spotify.link"],
  },
  appleMusic: {
    name: "Apple Music",
    domains: ["music.apple.com"],
  },
  youtube: {
    name: "YouTube",
    domains: ["youtube.com", "youtu.be"],
  },
  instagram: {
    name: "Instagram",
    domains: ["instagram.com"],
  },
  facebook: {
    name: "Facebook",
    domains: ["facebook.com", "fb.com", "fb.me"],
  },
  tiktok: {
    name: "TikTok",
    domains: ["tiktok.com"],
  },
  bluesky: {
    name: "Bluesky",
    domains: ["bsky.app"],
  },
  threads: {
    name: "Threads",
    domains: ["threads.com", "threads.net"],
  },
  // Mastodon is federated, so only the biggest servers can be recognized.
  mastodon: {
    name: "Mastodon",
    domains: ["mastodon.social", "mastodon.online", "mstdn.social", "mas.to"],
  },
  x: {
    name: "X (Twitter)",
    domains: ["x.com", "twitter.com"],
  },
  linkedin: {
    name: "LinkedIn",
    domains: ["linkedin.com"],
  },
  reverbnation: {
    name: "ReverbNation",
    domains: ["reverbnation.com"],
  },
  mixcloud: {
    name: "Mixcloud",
    domains: ["mixcloud.com"],
  },
  audiomack: {
    name: "Audiomack",
    domains: ["audiomack.com"],
  },
  tidal: {
    name: "Tidal",
    domains: ["tidal.com"],
  },
  twitch: {
    name: "Twitch",
    domains: ["twitch.tv"],
  },
  patreon: {
    name: "Patreon",
    domains: ["patreon.com"],
  },
  kofi: {
    name: "Ko-fi",
    domains: ["ko-fi.com"],
  },
  substack: {
    name: "Substack",
    domains: ["substack.com"],
  },
  linktree: {
    name: "Linktree",
    domains: ["linktr.ee"],
  },
} as const satisfies Record<string, PlatformDefinition>;

export type ProfileLinkPlatform = keyof typeof PROFILE_LINK_PLATFORMS;

const PLATFORM_KEYS = Object.keys(
  PROFILE_LINK_PLATFORMS,
) as ProfileLinkPlatform[];

export type ProfileLink = {
  url: string;
  label: string | null;
};

export const PROFILE_LINK_URL_MAX_LENGTH = 2000;
export const PROFILE_LINK_LABEL_MAX_LENGTH = 100;

function hostMatches(url: string, domains: readonly string[]): boolean {
  const host = new URL(url).hostname;
  return domains.some((d) => host === d || host.endsWith(`.${d}`));
}

/** Which platform a typed, pasted or saved address belongs to. */
export function platformForUrl(raw: string): ProfileLinkPlatform {
  const url = normalizeWebUrl(raw);
  if (!url) return "website";
  return (
    PLATFORM_KEYS.find((key) =>
      hostMatches(url, PROFILE_LINK_PLATFORMS[key].domains),
    ) ?? "website"
  );
}

/** What to call a link on a profile page. */
export function profileLinkText(link: ProfileLink): string {
  if (link.label) return link.label;
  const platform = platformForUrl(link.url);
  return platform === "website"
    ? displayHost(link.url)
    : PROFILE_LINK_PLATFORMS[platform].name;
}

const profileLinkInputSchema = z
  .object({
    url: z.string(),
    label: z.string(),
  })
  .transform((input, ctx): ProfileLink => {
    const fail = (message: string) => {
      ctx.addIssue({ code: "custom", message });
      return z.NEVER;
    };
    const url = normalizeWebUrl(input.url);
    if (!url) return fail("Enter a web address, like https://example.com");
    if (url.length > PROFILE_LINK_URL_MAX_LENGTH) {
      return fail("That web address is too long");
    }
    const label = input.label.trim() || null;
    if (label && label.length > PROFILE_LINK_LABEL_MAX_LENGTH) {
      return fail(
        `Link text can be at most ${PROFILE_LINK_LABEL_MAX_LENGTH} characters`,
      );
    }
    return { url, label };
  });

/** The editor's submitted value: every link, in order, as JSON. */
export const profileLinksCodec = jsonCodec(z.array(profileLinkInputSchema));

/** The first problem with a submitted list, naming which link it's on. */
export function profileLinksErrorMessage(error: z.ZodError): string {
  const [issue] = error.issues;
  const [index] = issue.path;
  return typeof index === "number"
    ? `Link ${index + 1}: ${issue.message}`
    : issue.message;
}
