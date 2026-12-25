import { redirect } from "react-router";
import { fileStore } from "~/lib/storage.server";
import { Route } from "./+types/legacy-media-redirect";

// Images, recordings and documents used to be files in `public/`. The ones that
// content linked to are now in the uploads bucket at `library/<old path>`, and
// links from outside the site (old emails, search results) still use the old
// address. The rest are gone, and the bucket says so.

/** Part of the site's design, so still in `public/`, under another name. */
const MOVED: Record<string, string> = {
  "/wp-content/uploads/2020/04/Logo_orange_transparent.png":
    "/brand/logo-orange.png",
  "/wp-content/uploads/2025/04/cropped-SiS_Logo-300x300.png":
    "/brand/logo-square.png",
};

export function loader({ request }: Route.LoaderArgs) {
  let segments: string[];
  try {
    segments = new URL(request.url).pathname.split("/").map(decodeURIComponent);
  } catch {
    throw new Response("Not found", { status: 404 });
  }
  // Post images were served from /posts/images/ until #624
  const path = segments.join("/").replace(/^\/posts\//, "/post-content/");
  // Encoded the way the files' own links are: S3 reads a bare + as a space
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  return redirect(MOVED[path] ?? fileStore.url(`library${encoded}`), 301);
}
