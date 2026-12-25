import { useFetcher } from "react-router";
import { createServerValidate } from "@tanstack/react-form-remix";
import { requireAuthMiddleware } from "~/lib/auth-middleware";
import { formatShortDate } from "~/lib/dateFormat";
import {
  CLASSIFIED_AD_LIFETIME_DAYS,
  classifiedAdRenewableFrom,
  classifiedAdRenewalCutoff,
} from "~/lib/db/schema";
import { userContext } from "~/lib/auth-context";
import { readDbContext } from "~/lib/db-context";
import { getAbility } from "~/lib/ability.server";
import {
  AttachmentsChangedError,
  attachBlob,
  removeAttachment,
  reorderAttachments,
} from "~/lib/attachments.server";
import { isUserRestricted } from "~/lib/userRestrictions.server";
import { CLASSIFIEDS_SUSPENDED_MESSAGE } from "~/lib/classifieds";
import {
  classifiedCategoryExists,
  getClassifiedAdForEditing,
  getClassifiedAdPhotos,
  listClassifiedCategoryOptions,
  renewClassifiedAd,
  setClassifiedAdFulfilled,
  updateClassifiedAd,
} from "~/lib/classifieds.server";
import { formStateFromError } from "~/lib/formErrors";
import { Button } from "~/components/ui/Button";
import { Breadcrumbs } from "~/components/ui/Breadcrumbs";
import { Heading1 } from "~/components/ui/Typography";
import {
  classifiedAdFormError,
  classifiedAdFormOptions,
  classifiedAdFormSchema,
  validateClassifiedAdFormValues,
} from "./classifiedAdForm";
import { ClassifiedAdForm } from "./components/ClassifiedAdForm";
import { ClassifiedAdImagesEditor } from "./components/ClassifiedAdImagesEditor";
import { Route } from "./+types/edit";

export const middleware = [requireAuthMiddleware];

export function meta(_args: Route.MetaArgs) {
  return [
    { title: "Edit classified ad – Songwriters in Seattle" },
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
  const ability = await getAbility(context);
  // The poster edits their own ad; an admin can edit anyone's (#208), but
  // only the poster manages its status, renewal and so on.
  const ad = await getClassifiedAdForEditing(
    parseAdId(params.adId),
    ability,
    db,
  );
  if (!ad) throw new Response("Not Found", { status: 404 });
  const isOwn = ability.canOne("manage", "ClassifiedAd", ad);

  return {
    isOwn,
    // A suspended poster can't post or change ads, only mark one fulfilled.
    postingSuspended:
      isOwn && (await isUserRestricted(viewer.id, "classifieds")),
    images: (await getClassifiedAdPhotos([ad.id], db)).get(ad.id) ?? [],
    status: ad.status,
    expiresAt: ad.expiresAt,
    // Decided here, on the server, so the page and the action agree.
    canRenew:
      ad.status === "expired" ||
      (ad.status === "open" && ad.expiresAt <= classifiedAdRenewalCutoff()),
    categories: await listClassifiedCategoryOptions(db),
    initialValues: {
      title: ad.title,
      description: ad.description,
      categoryId: String(ad.categoryId),
    },
  };
}

const serverValidate = createServerValidate({
  ...classifiedAdFormOptions,
  onServerValidate: () => undefined,
});

export async function action({ request, params, context }: Route.ActionArgs) {
  const viewer = context.get(userContext)!;
  const adId = parseAdId(params.adId);
  const formData = await request.formData();
  const actionType = formData.get("_action");

  // Everything here but marking an ad fulfilled changes what's posted, which
  // a suspended member can't do. The page hides these controls from them,
  // so this only catches a stale tab or a hand-made request.
  if (
    actionType !== "markFulfilled" &&
    (await isUserRestricted(viewer.id, "classifieds"))
  ) {
    throw new Response(CLASSIFIEDS_SUSPENDED_MESSAGE, { status: 403 });
  }

  // The poster, or an admin, can change an ad's content and photos.
  const ability = await getAbility(context);
  const mayEdit = (await getClassifiedAdForEditing(adId, ability)) !== null;

  switch (actionType) {
    case "addImage": {
      if (!mayEdit) throw new Response("Not Found", { status: 404 });
      const rawBlobId = String(formData.get("blobId") ?? "");
      if (!/^\d+$/.test(rawBlobId)) {
        throw new Response("Bad Request", { status: 400 });
      }
      const blobId = Number(rawBlobId);
      const result = await attachBlob({
        recordType: "classified_ad",
        recordId: adId,
        name: "photos",
        blobId,
        actorId: viewer.id,
      });
      return "error" in result ? { imageError: result.error } : { ok: true };
    }
    case "removeImage": {
      const imageId = Number(formData.get("imageId"));
      if (!mayEdit || !Number.isInteger(imageId)) {
        throw new Response("Not Found", { status: 404 });
      }
      const removed = await removeAttachment({
        recordType: "classified_ad",
        recordId: adId,
        attachmentId: imageId,
      });
      if (!removed) throw new Response("Not Found", { status: 404 });
      return { ok: true };
    }
    case "reorderImages": {
      const ids = formData.getAll("id").map(Number);
      if (!mayEdit || !ids.every(Number.isInteger)) {
        throw new Response("Not Found", { status: 404 });
      }
      try {
        await reorderAttachments({
          recordType: "classified_ad",
          recordId: adId,
          name: "photos",
          orderedIds: ids,
        });
      } catch (e) {
        if (e instanceof AttachmentsChangedError) {
          return {
            imageError:
              "The photos changed while you were reordering. They've been reloaded; try again.",
          };
        }
        throw e;
      }
      return { ok: true };
    }
    case "updateAd": {
      let parsedData;
      try {
        parsedData = classifiedAdFormSchema.parse(
          await serverValidate(formData),
        );
      } catch (e) {
        return { formState: formStateFromError(e) };
      }
      const result = validateClassifiedAdFormValues(parsedData);
      if ("error" in result) return classifiedAdFormError(result.error);
      if (!(await classifiedCategoryExists(result.data.categoryId))) {
        return classifiedAdFormError("That category no longer exists");
      }
      if (!(await updateClassifiedAd(adId, ability, result.data))) {
        throw new Response("Not Found", { status: 404 });
      }
      return { ok: true };
    }
    case "renew": {
      if (!(await renewClassifiedAd(adId, ability))) {
        throw new Response("Not Found", { status: 404 });
      }
      // `renewed` lets the page confirm it: renewing an ad that's still
      // early in its term moves the date by minutes, so nothing on screen
      // would otherwise change.
      return { ok: true, renewed: true };
    }
    case "markFulfilled":
    case "reopen": {
      const changed = await setClassifiedAdFulfilled(
        adId,
        ability,
        actionType === "markFulfilled",
      );
      if (!changed) throw new Response("Not Found", { status: 404 });
      return { ok: true };
    }
    default:
      throw new Response("Bad Request", { status: 400 });
  }
}

type LoaderData = Route.ComponentProps["loaderData"];

/** The poster's view of where their ad stands, and what they can do about it. */
function AdStatusPanel({
  status,
  expiresAt,
  canRenew,
  postingSuspended,
}: Pick<LoaderData, "status" | "expiresAt" | "canRenew" | "postingSuspended">) {
  const statusFetcher = useFetcher<typeof action>();
  const busy = statusFetcher.state !== "idle";
  const justRenewed =
    !busy && statusFetcher.data && "renewed" in statusFetcher.data;
  const expiryDate = formatShortDate(expiresAt);

  const summary = {
    open: `This ad is open until ${expiryDate}.${
      canRenew || postingSuspended
        ? ""
        : ` You can renew it starting ${formatShortDate(classifiedAdRenewableFrom(expiresAt))}.`
    }`,
    fulfilled: "Marked fulfilled.",
    expired: `This ad expired on ${expiryDate}.`,
  }[status];
  const renew = {
    action: "renew",
    label: `Renew for ${CLASSIFIED_AD_LIFETIME_DAYS} days`,
  };
  const allActions = {
    open: [
      { action: "markFulfilled", label: "Mark fulfilled" },
      ...(canRenew ? [renew] : []),
    ],
    fulfilled: [{ action: "reopen", label: "Reopen" }],
    expired: [renew],
  }[status];
  // A suspended member can only take an ad down, not put it back up.
  const actions = postingSuspended
    ? allActions.filter(({ action }) => action === "markFulfilled")
    : allActions;

  return (
    <div className="flex flex-wrap items-center gap-3">
      <p className="text-sm text-gray-600">{summary}</p>
      {actions.map(({ action, label }) => (
        <Button
          key={action}
          type="button"
          disabled={busy}
          onClick={() =>
            statusFetcher.submit({ _action: action }, { method: "post" })
          }
        >
          {label}
        </Button>
      ))}
      {justRenewed && (
        <output className="text-green-700 text-sm">
          Renewed. Open until {expiryDate}.
        </output>
      )}
    </div>
  );
}

export default function EditClassifiedAd({
  loaderData,
  params,
}: Route.ComponentProps) {
  const { isOwn, postingSuspended, images, categories, initialValues } =
    loaderData;

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[
          { label: "Classifieds", to: "/classifieds" },
          { label: initialValues.title, to: `/classifieds/${params.adId}` },
          { label: "Edit" },
        ]}
      />
      <Heading1>Edit classified ad</Heading1>

      {isOwn ? (
        <AdStatusPanel
          status={loaderData.status}
          expiresAt={loaderData.expiresAt}
          canRenew={loaderData.canRenew}
          postingSuspended={postingSuspended}
        />
      ) : (
        <p className="text-sm text-gray-600">
          You&rsquo;re editing another member&rsquo;s ad as an admin.
        </p>
      )}

      {postingSuspended ? (
        <p className="text-red-600">{CLASSIFIEDS_SUSPENDED_MESSAGE}</p>
      ) : (
        <>
          <ClassifiedAdForm
            actionName="updateAd"
            submitLabel="Save"
            categories={categories}
            initialValues={initialValues}
          />
          <ClassifiedAdImagesEditor images={images} />
        </>
      )}
    </div>
  );
}
