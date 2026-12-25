import type { ReactNode } from "react";
import type { ClassifiedStatus } from "~/lib/db/schema";
import { formatShortDate } from "~/lib/dateFormat";
import { variantUrl } from "~/lib/attachments";
import { Box } from "~/components/ui/Box";
import { Heading } from "~/components/ui/Typography";
import { Markdown } from "~/components/ui/Markdown";
import { TextLink } from "~/components/ui/TextLink";
import { PosterByline } from "./PosterByline";

const STATUS_NOTICE: Record<ClassifiedStatus, string | null> = {
  open: null,
  fulfilled: "This ad has been marked fulfilled.",
  expired: "This ad has expired.",
};

export type ClassifiedAdViewAd = {
  id: number;
  title: string;
  description: string;
  status: ClassifiedStatus;
  categoryName: string;
  createdAt: Date;
};

export type ClassifiedAdViewImage = {
  id: number;
  url: string;
  variants?: Record<string, string>;
};

/** An ad's photos; each opens full size in a new tab. */
function ClassifiedAdPhotos({
  images,
  title,
}: {
  images: ClassifiedAdViewImage[];
  title: string;
}) {
  return (
    <ul className="flex flex-wrap gap-3 list-none p-0">
      {images.map((image, index) => (
        <li key={image.id}>
          <a href={image.url} target="_blank" rel="noopener noreferrer">
            <img
              src={variantUrl(image, "large")}
              alt={`${title} (${index + 1} of ${images.length})`}
              loading="lazy"
              className="h-40 w-auto max-w-full object-cover border-2 border-black"
            />
          </a>
        </li>
      ))}
    </ul>
  );
}

/**
 * A classified ad shown in full: title, category, poster, posted date, a
 * notice if it's no longer open, and its Markdown description. Shared by the
 * ad's own page and the messaging pages that show the ad a conversation is
 * about, so the two can't drift apart.
 *
 * `poster` and `actions` are optional extras for the meta line (the
 * messaging pages already name the other member, so they leave `poster` out).
 * `linkTitle` makes the title a link to the ad's own page, for use anywhere
 * else.
 */
export function ClassifiedAdView({
  ad,
  poster,
  actions,
  images = [],
  headingLevel = 1,
  linkTitle = false,
}: {
  ad: ClassifiedAdViewAd;
  images?: ClassifiedAdViewImage[];
  poster?: { name: string; image: string | null };
  actions?: ReactNode;
  headingLevel?: 1 | 2;
  linkTitle?: boolean;
}) {
  const notice = STATUS_NOTICE[ad.status];

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Heading level={headingLevel} className="mb-0">
          {linkTitle ? (
            <TextLink to={`/classifieds/${ad.id}`}>{ad.title}</TextLink>
          ) : (
            ad.title
          )}
        </Heading>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-gray-600">
          <span>{ad.categoryName}</span>
          {poster && <PosterByline name={poster.name} image={poster.image} />}
          <span>Posted {formatShortDate(ad.createdAt)}</span>
          {actions}
        </div>
      </div>

      {notice && <Box variant="warning">{notice}</Box>}

      {images.length > 0 && (
        <ClassifiedAdPhotos images={images} title={ad.title} />
      )}

      <Markdown content={ad.description} />
    </div>
  );
}
