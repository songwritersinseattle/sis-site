import { useState } from "react";
import { useFetcher } from "react-router";
import { userContext } from "~/lib/auth-context";
import {
  liftUserRestriction,
  restrictUser,
} from "~/lib/userRestrictions.server";
import { deactivateUsers } from "~/lib/users.server";
import {
  deleteClassifiedAd,
  dismissClassifiedAdReports,
  getReportedClassifiedAds,
} from "~/lib/classifiedModeration.server";
import {
  UserRestrictionControls,
  type RestrictionControls,
} from "~/components/admin/UserRestrictionControls";
import { LocalDateTime } from "~/components/LocalDateTime";
import { Button } from "~/components/ui/Button";
import { ConfirmDialog } from "~/components/ui/ConfirmDialog";
import { Markdown } from "~/components/ui/Markdown";
import { TextLink } from "~/components/ui/TextLink";
import { Route } from "./+types/classified-reports";

export async function loader({ context }: Route.LoaderArgs) {
  const reports = await getReportedClassifiedAds();
  return { reports, currentUserId: context.get(userContext)!.id };
}

export async function action({ request, context }: Route.ActionArgs) {
  const currentUserId = context.get(userContext)!.id;
  const formData = await request.formData();
  const actionType = formData.get("_action") as string;
  const targetUserId = String(formData.get("userId") ?? "");
  // The suspend actions below take a client-supplied userId — never let one
  // apply to the acting admin's own account (the UI hides the buttons for
  // it, but the request body isn't trustworthy on its own).
  if (
    (actionType === "suspendPosting" || actionType === "suspendAccount") &&
    (!targetUserId || targetUserId === currentUserId)
  ) {
    throw new Response("Bad Request", { status: 400 });
  }
  const reason = (formData.get("reason") as string | null)?.trim() || null;

  switch (actionType) {
    case "dismissAd":
    case "deleteAd": {
      const adId = Number(formData.get("adId"));
      if (!Number.isInteger(adId)) {
        throw new Response("Bad Request", { status: 400 });
      }
      await (actionType === "dismissAd"
        ? dismissClassifiedAdReports(adId)
        : deleteClassifiedAd(adId));
      return { ok: true };
    }
    case "suspendPosting": {
      await restrictUser(targetUserId, "classifieds", reason);
      return { ok: true };
    }
    case "restorePosting": {
      await liftUserRestriction(targetUserId, "classifieds");
      return { ok: true };
    }
    case "suspendAccount": {
      await deactivateUsers([targetUserId], reason);
      return { ok: true };
    }
    default:
      throw new Response("Bad Request", { status: 400 });
  }
}

type ReportItem = Route.ComponentProps["loaderData"]["reports"][number];

const POSTING_RESTRICTION: RestrictionControls = {
  noun: "posting",
  suspendAction: "suspendPosting",
  restoreAction: "restorePosting",
  suspendDescription:
    "They won't be able to post, edit or renew classified ads. Their existing ads stay up until you delete them.",
  restoreDescription: "They'll be able to post classified ads again.",
};

function ReportActions({ item }: { item: ReportItem }) {
  const fetcher = useFetcher();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [confirmingDismiss, setConfirmingDismiss] = useState(false);
  const pending = fetcher.state !== "idle";
  const adId = String(item.adId);

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <TextLink to={`/classifieds/${item.adId}/edit`}>Edit ad</TextLink>
        <Button
          type="button"
          size="sm"
          className="bg-red-600 hover:bg-red-800"
          disabled={pending}
          onClick={() => setConfirmingDelete(true)}
        >
          Delete ad
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={pending}
          onClick={() => setConfirmingDismiss(true)}
        >
          Dismiss
        </Button>
      </div>
      <ConfirmDialog
        open={confirmingDismiss}
        onOpenChange={setConfirmingDismiss}
        title="Dismiss this report?"
        description="The report is marked handled and removed from the queue without changing the ad."
        confirmLabel="Dismiss"
        onConfirm={async () =>
          fetcher.submit({ _action: "dismissAd", adId }, { method: "post" })
        }
      />
      <ConfirmDialog
        open={confirmingDelete}
        onOpenChange={setConfirmingDelete}
        title="Delete this ad?"
        description="The ad is permanently removed, along with its reports. Suspend the poster's posting or account separately if they shouldn't be posting at all."
        confirmLabel="Delete"
        destructive
        onConfirm={async () =>
          fetcher.submit({ _action: "deleteAd", adId }, { method: "post" })
        }
      />
    </>
  );
}

function ReportRow({
  item,
  currentUserId,
}: {
  item: ReportItem;
  currentUserId: string;
}) {
  const { poster } = item;

  return (
    <li className="border-2 border-black p-4 space-y-3">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <span className="font-bold">
          <TextLink to={`/classifieds/${item.adId}`}>{item.title}</TextLink>
        </span>
        <span className="text-sm text-gray-600">
          {item.categoryName} · {item.status} · posted{" "}
          <LocalDateTime value={item.createdAt} /> by {poster.name} (
          {poster.email})
          {poster.banned && (
            <span className="ml-1 text-xs font-bold text-red-600">
              suspended
            </span>
          )}
        </span>
      </div>

      <p className="text-sm text-gray-600">
        Reported {item.reportCount} time{item.reportCount === 1 ? "" : "s"} by{" "}
        {item.reporterNames.join(", ")}
        {item.reasons.length > 0 && <>: {item.reasons.join("; ")}</>}
      </p>

      {item.images.length > 0 && (
        <ul className="flex flex-wrap gap-2 list-none p-0">
          {item.images.map((image, index) => (
            <li key={image.id}>
              <a href={image.url} target="_blank" rel="noopener noreferrer">
                <img
                  src={image.url}
                  alt={`${item.title} (${index + 1} of ${item.images.length})`}
                  loading="lazy"
                  className="h-24 w-auto object-cover border-2 border-black"
                />
              </a>
            </li>
          ))}
        </ul>
      )}

      <Markdown content={item.description} className="bg-light-grey p-3" />

      <ReportActions item={item} />

      {poster.userId !== currentUserId && (
        <ul className="space-y-2">
          <UserRestrictionControls
            userId={poster.userId}
            name={poster.name}
            banned={poster.banned}
            restricted={poster.postingSuspended}
            restriction={POSTING_RESTRICTION}
          />
        </ul>
      )}
    </li>
  );
}

export default function AdminClassifiedReports({
  loaderData,
}: Route.ComponentProps) {
  const { reports, currentUserId } = loaderData;

  return (
    <div>
      <h2 className="font-serif text-2xl font-bold mb-6">
        Classified Ad Reports
      </h2>
      {reports.length === 0 ? (
        <p className="text-gray-600">No reported ads right now.</p>
      ) : (
        <ul className="space-y-4">
          {reports.map((item) => (
            <ReportRow
              key={item.adId}
              item={item}
              currentUserId={currentUserId}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
