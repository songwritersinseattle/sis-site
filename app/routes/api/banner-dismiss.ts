import { data } from "react-router";
import { userContext } from "~/lib/auth-context";
import {
  BannerAlreadyDismissedError,
  BannerNotDismissibleError,
  dismissBanner,
} from "~/lib/banners.server";
import { Route } from "./+types/banner-dismiss";

export async function action({ params, context }: Route.ActionArgs) {
  const user = context.get(userContext);
  if (!user) {
    throw new Response("Unauthorized", { status: 401 });
  }

  const bannerId = Number(params.bannerId);
  if (!Number.isInteger(bannerId)) {
    throw new Response("Not Found", { status: 404 });
  }

  // The two expected failures are *returned*, not thrown: this runs as a
  // fetcher action on the home page, and a thrown response would replace the
  // whole page with the error boundary over what is a harmless stale click
  // (the same banner dismissed in another tab, or one that has since ended).
  // The banner is gone either way once the loader revalidates.
  try {
    await dismissBanner(user.id, bannerId);
  } catch (error) {
    if (error instanceof BannerAlreadyDismissedError) {
      return data({ error: "Already dismissed" }, { status: 409 });
    }
    if (error instanceof BannerNotDismissibleError) {
      return data({ error: "This banner can't be dismissed" }, { status: 400 });
    }
    throw error;
  }

  return data({ error: null });
}
