import { redirect } from "react-router";
import { Route } from "./+types/legacy-page-redirect";

// Recovers old WordPress-style pagination URLs (/page/3) into the new
// /posts/page/:page structure.
export function loader({ params }: Route.LoaderArgs) {
  if (!/^\d+$/.test(params.page!)) {
    throw new Response("Not Found", { status: 404 });
  }

  return redirect(`/posts/page/${params.page}`, 301);
}
