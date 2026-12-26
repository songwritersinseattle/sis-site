import { createServerValidate } from "@tanstack/react-form-remix";
import { readDbContext } from "~/lib/db-context";
import {
  bannerStatus,
  countBannerDismissals,
  updateBanner,
} from "~/lib/banners.server";
import { Breadcrumbs } from "~/components/ui/Breadcrumbs";
import { instantToLocal } from "~/lib/events/eventTime";
import { formLevelError, formStateFromError } from "~/lib/formErrors";
import {
  BANNER_FORM_BOOLEANS,
  bannerFormOptions,
  bannerFormSchema,
} from "./bannerForm";
import { validateBannerFormValues } from "./bannerValidation.server";
import { BannerForm } from "./components/BannerForm";
import { Route } from "./+types/show";
import { findBannerById } from "~/lib/repositories/banners.server";

/** A datetime-local input's value ("YYYY-MM-DDTHH:MM") for an instant, in Pacific time. */
function toDateTimeInputValue(instant: Date | null): string | null {
  if (!instant) return null;
  const { date, time } = instantToLocal(instant);
  return `${date}T${time}`;
}

export async function loader({ params, context }: Route.LoaderArgs) {
  const db = context.get(readDbContext);
  const bannerId = Number(params.bannerId);
  if (!Number.isInteger(bannerId)) {
    throw new Response("Not Found", { status: 404 });
  }

  const banner = await findBannerById(db, bannerId);
  if (!banner) throw new Response("Not Found", { status: 404 });

  return {
    status: bannerStatus(banner),
    dismissalCount: await countBannerDismissals(db, bannerId),
    initialValues: {
      title: banner.title,
      body: banner.body,
      variant: banner.variant,
      audience: banner.audience,
      dismissible: banner.dismissible,
      active: banner.active,
      startsAt: toDateTimeInputValue(banner.startsAt),
      endsAt: toDateTimeInputValue(banner.endsAt),
      sortOrder: banner.sortOrder,
    },
  };
}

// See index.tsx's serverValidateCreate comment — the real validation runs
// post-parse in validateBannerFormValues.
const serverValidateUpdate = createServerValidate({
  ...bannerFormOptions,
  onServerValidate: () => undefined,
});

export async function action({ request, params }: Route.ActionArgs) {
  const bannerId = Number(params.bannerId);
  if (!Number.isInteger(bannerId)) {
    throw new Response("Not Found", { status: 404 });
  }

  const formData = await request.formData();
  const actionType = formData.get("_action") as string;

  switch (actionType) {
    case "updateBanner": {
      let parsedData;
      try {
        parsedData = bannerFormSchema.parse(
          await serverValidateUpdate(formData, {
            booleans: BANNER_FORM_BOOLEANS,
          }),
        );
      } catch (e) {
        return { formState: formStateFromError(e) };
      }
      const result = validateBannerFormValues(parsedData);
      if ("error" in result) {
        return formLevelError(result.error);
      }
      // Blank means "put it last" only on create; on edit there's nothing to
      // put it last among, and silently keeping the old value while saying
      // "Saved!" would be misleading.
      const { sortOrder, ...fields } = result.data;
      if (sortOrder == null) {
        return formLevelError("Sort order is required");
      }
      await updateBanner(bannerId, { ...fields, sortOrder });
      return { ok: true };
    }
    default:
      throw new Response("Bad Request", { status: 400 });
  }
}

export default function AdminBannerShow({ loaderData }: Route.ComponentProps) {
  const { status, dismissalCount, initialValues } = loaderData;

  return (
    <div className="space-y-8">
      <Breadcrumbs
        items={[
          { label: "Admin", to: "/admin" },
          { label: "Banners", to: "/admin/cms/banners" },
          { label: initialValues.title || "Banner" },
        ]}
      />

      <div>
        <h2 className="font-serif text-2xl font-bold">
          {initialValues.title || "Banner"}
        </h2>
        <p className="text-sm text-gray-500 mt-1">
          {status[0].toUpperCase() + status.slice(1)} · dismissed by{" "}
          {dismissalCount} {dismissalCount === 1 ? "member" : "members"}
        </p>
        <p className="text-sm text-gray-500 mt-1">
          Editing a banner doesn&rsquo;t bring it back for members who already
          dismissed it. To show something new to everyone, create a new banner.
        </p>
      </div>

      <BannerForm
        actionName="updateBanner"
        submitLabel="Save"
        initialValues={initialValues}
      />
    </div>
  );
}
