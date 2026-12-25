import { youtube } from "@googleapis/youtube";
import YoutubeGallery from "~/components/YoutubeGallery";
import { env } from "~/lib/env";
import { pageMeta } from "~/lib/pageMeta";
import { Route } from "./+types/video";

const CHANNEL_ID = "UCCD5R-KyRWKA52VC4uM26rg";

async function getYoutubeVideos() {
  const YOUTUBE_API_KEY = env.YOUTUBE_API_KEY;

  if (!YOUTUBE_API_KEY) {
    return [];
  }

  const youtubeClient = youtube({
    version: "v3",
    auth: YOUTUBE_API_KEY,
  });

  const videos = await youtubeClient.search.list({
    channelId: CHANNEL_ID,
    part: ["snippet"],
    type: ["video"],
    order: "date",
    maxResults: 20,
  });

  return videos.data.items ?? [];
}

export async function loader(_args: Route.LoaderArgs) {
  const videos = await getYoutubeVideos();
  return { videos };
}

export function meta(_args: Route.MetaArgs) {
  return pageMeta({ title: "Video", path: "/video" });
}

export default function VideoPage({ loaderData }: Route.ComponentProps) {
  return (
    <>
      <div className="prose prose-lg max-w-none mb-10">
        <p>
          Below is just a sample of the videos from Songwriters in Seattle.
          Please visit and subscribe to{" "}
          <a href="http://www.youtube.com/songwritersinseattle">
            our YouTube channel
          </a>{" "}
          for more. Also, visit{" "}
          <a href="http://www.youtube.com/playlist?list=PL8E65A72ACA1C79EE">
            our playlist on the SoulTribe TV channel
          </a>{" "}
          for an archive of our monthly Soulfood Books &amp; Cafe showcase.
        </p>
      </div>
      <YoutubeGallery videos={loaderData.videos} />
    </>
  );
}
