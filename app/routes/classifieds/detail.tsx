import { requireAuthMiddleware } from "~/lib/auth-middleware";
import { userContext } from "~/lib/auth-context";
import { getAbility } from "~/lib/ability.server";
import { readDbContext } from "~/lib/db-context";
import {
  getClassifiedAdForViewing,
  getClassifiedAdPhotos,
} from "~/lib/classifieds.server";
import { hasViewerReported, submitReport } from "~/lib/reports.server";
import { Link } from "react-router";
import { getPublicProfile } from "~/lib/users.server";
import { ClassifiedAdView } from "~/components/classifieds/ClassifiedAdView";
import { ReportButton } from "~/components/ReportButton";
import { Breadcrumbs } from "~/components/ui/Breadcrumbs";
import { ButtonLink } from "~/components/ui/Button";
import { Route } from "./+types/detail";

// Members only, like the listing; a logged-out visitor is sent to log in
// and brought back here.
export const middleware = [requireAuthMiddleware];

export function meta({ loaderData }: Route.MetaArgs) {
  return [
    {
      title: `${loaderData?.ad.title ?? "Classified ad"} – Songwriters in Seattle`,
    },
    { name: "robots", content: "noindex" },
  ];
}

function parseAdId(raw: string | undefined): number {
  const adId = Number(raw);
  if (!Number.isInteger(adId)) throw new Response("Not Found", { status: 404 });
  return adId;
}

export async function loader({ params, context }: Route.LoaderArgs) {
  const viewer = context.get(userContext)!;
  const db = context.get(readDbContext);
  const adId = parseAdId(params.adId);

  const ad = await getClassifiedAdForViewing(adId, db);
  if (!ad) throw new Response("Not Found", { status: 404 });

  const { createdAt, posterId, ...rest } = ad;
  const ability = await getAbility(context);
  const isOwn = ability.canOne("manage", "ClassifiedAd", { posterId });
  // Respond via messaging (#205). Only offered on an open ad that isn't the
  // viewer's own. A poster whose profile is hidden can still be messaged
  // about their ad, but a deactivated or unclaimed account can't be, so
  // the button would only lead to a 404.
  const canRespond =
    !isOwn &&
    ad.status === "open" &&
    (await getPublicProfile(posterId, viewer, ability, undefined, {
      viaClassifiedAd: true,
    })) !== null;
  return {
    ad: {
      ...rest,
      createdAt,
      isOwn,
      images: (await getClassifiedAdPhotos([adId], db)).get(adId) ?? [],
      alreadyReported:
        !isOwn &&
        (await hasViewerReported(
          { kind: "classified_ad", adId },
          viewer.id,
          db,
        )),
      canRespond,
      posterId,
    },
  };
}

export async function action({ request, params, context }: Route.ActionArgs) {
  const viewer = context.get(userContext)!;
  const adId = parseAdId(params.adId);

  const formData = await request.formData();
  if (formData.get("_action") !== "reportAd") {
    throw new Response("Bad Request", { status: 400 });
  }

  const reasonRaw = formData.get("reason");
  const reason = typeof reasonRaw === "string" ? reasonRaw : null;
  return submitReport({ kind: "classified_ad", adId }, viewer.id, reason);
}

export default function ClassifiedAdDetail({
  loaderData,
}: Route.ComponentProps) {
  const { ad } = loaderData;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Breadcrumbs
          items={[
            { label: "Classifieds", to: "/classifieds" },
            { label: ad.title },
          ]}
        />
        {ad.isOwn && (
          <ButtonLink to={`/classifieds/${ad.id}/edit`} size="sm">
            Edit your ad
          </ButtonLink>
        )}
      </div>

      <ClassifiedAdView
        ad={ad}
        images={ad.images}
        poster={{ name: ad.posterName, image: ad.posterImage }}
        actions={
          !ad.isOwn && (
            <ReportButton
              action="reportAd"
              alreadyReported={ad.alreadyReported}
              confirmTitle="Report this ad?"
            />
          )
        }
      />

      {ad.canRespond && (
        <Link
          to={`/messages/new/${ad.posterId}?ad=${ad.id}`}
          className="inline-block bg-almost-black text-white rounded-full px-8 py-3 hover:bg-gray-700"
        >
          Message {ad.posterName} about this ad
        </Link>
      )}
    </div>
  );
}
