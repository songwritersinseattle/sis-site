import { Heading3 } from "~/components/ui/Typography";
import { TextLink } from "~/components/ui/TextLink";
import { CardShell } from "~/components/CardShell";
import { PosterByline } from "~/components/classifieds/PosterByline";

export type ClassifiedAdCardAd = {
  id: number;
  title: string;
  excerpt: string;
  categoryName: string;
  posterName: string;
  posterImage: string | null;
  postedOn: string;
  isOwn: boolean;
  /** The ad's first photo, if it has any. */
  thumbnailUrl: string | null;
};

export function ClassifiedAdCard({ ad }: { ad: ClassifiedAdCardAd }) {
  return (
    <CardShell layout="list" imageUrl={ad.thumbnailUrl}>
      <div className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4">
          <Heading3 className="mb-0">
            <TextLink to={`/classifieds/${ad.id}`}>{ad.title}</TextLink>
          </Heading3>
          <span className="text-sm text-gray-600">{ad.categoryName}</span>
        </div>
        <p className="text-gray-800">{ad.excerpt}</p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-gray-600">
          <PosterByline name={ad.posterName} image={ad.posterImage} />
          <span>Posted {ad.postedOn}</span>
          {ad.isOwn && (
            <TextLink to={`/classifieds/${ad.id}/edit`} size="sm">
              Edit your ad
            </TextLink>
          )}
        </div>
      </div>
    </CardShell>
  );
}
