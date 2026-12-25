import { Link } from "react-router";
import { formatPostDate } from "~/lib/postDate";

type Props = {
  /** Null for a draft, which has no date yet. */
  publishedAt: Date | null;
  authorName: string | null;
  /** The login the author archive is keyed by, when there is one. */
  authorLogin: string | null;
  className?: string;
};

/** "August 25, 2013 · by Char Seawell", the author linking to their archive. */
export default function PostByline({
  publishedAt,
  authorName,
  authorLogin,
  className = "text-sm text-gray-600",
}: Props) {
  return (
    <p className={className}>
      {publishedAt ? formatPostDate(publishedAt) : "Draft"}
      {authorName && (
        <>
          {" · by "}
          {authorLogin ? (
            <Link to={`/author/${authorLogin}`} className="hover:underline">
              {authorName}
            </Link>
          ) : (
            authorName
          )}
        </>
      )}
    </p>
  );
}
