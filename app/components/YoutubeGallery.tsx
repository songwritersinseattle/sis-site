import type { youtube_v3 } from "@googleapis/youtube";

interface Props {
  videos: youtube_v3.Schema$SearchResult[];
}

const dateFormat = new Intl.DateTimeFormat(["en-US"], {
  dateStyle: "long",
});

export default function YoutubeGallery({ videos }: Props) {
  return (
    <div className="grid md:grid-cols-2 not-prose gap-4">
      {videos.map((video) => {
        if (!video.snippet || !video.id?.videoId) {
          return null;
        }

        const link = `https://www.youtube.com/watch?v=${video.id.videoId}`;
        return (
          <div key={video.id.videoId}>
            <a href={link}>
              <img
                src={video.snippet.thumbnails?.medium?.url ?? ""}
                alt={video.snippet.title ?? video.id.videoId}
                className="mb-2"
              />
            </a>
            <div className="font-bold leading-none">
              <a
                href={link}
                className="text-sis-red"
                aria-label={video.snippet.title ?? video.id.videoId}
                dangerouslySetInnerHTML={{ __html: video.snippet.title ?? "" }}
              />
            </div>
            <ul>
              {video.snippet.publishedAt && (
                <li>
                  <time dateTime={video.snippet.publishedAt}>
                    {dateFormat.format(new Date(video.snippet.publishedAt))}
                  </time>
                </li>
              )}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
