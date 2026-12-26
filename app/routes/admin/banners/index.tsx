import { redirect, useFetcher } from "react-router";
import { useState } from "react";
import { createServerValidate } from "@tanstack/react-form-remix";
import { readDbContext } from "~/lib/db-context";
import {
  bannerStatus,
  createBanner,
  deleteBanner,
  listBannersWithDismissalCounts,
  type BannerStatus,
} from "~/lib/banners.server";
import { Button } from "~/components/ui/Button";
import { ConfirmDialog } from "~/components/ui/ConfirmDialog";
import { TextLink } from "~/components/ui/TextLink";
import { formLevelError, formStateFromError } from "~/lib/formErrors";
import {
  BANNER_FORM_BOOLEANS,
  bannerFormOptions,
  bannerFormSchema,
} from "./bannerForm";
import { validateBannerFormValues } from "./bannerValidation.server";
import { BannerForm } from "./components/BannerForm";
import { Route } from "./+types/index";

const STATUS_LABELS: Record<BannerStatus, string> = {
  active: "Active",
  scheduled: "Scheduled",
  expired: "Expired",
  inactive: "Inactive",
};

export async function loader({ context }: Route.LoaderArgs) {
  const db = context.get(readDbContext);
  const rows = await listBannersWithDismissalCounts(db);
  const now = new Date();
  return {
    banners: rows.map((banner) => ({
      id: banner.id,
      title: banner.title,
      body: banner.body,
      audience: banner.audience,
      sortOrder: banner.sortOrder,
      dismissalCount: banner.dismissalCount,
      status: bannerStatus(banner, now),
    })),
  };
}

// Cross-field checks (end after start, valid times) need the fully
// zod-parsed value, so they run in validateBannerFormValues after this
// rather than in onServerValidate — same split as the coupons admin.
const serverValidateCreate = createServerValidate({
  ...bannerFormOptions,
  onServerValidate: () => undefined,
});

export async function action({ request }: Route.ActionArgs) {
  const formData = await request.formData();
  const actionType = formData.get("_action") as string;

  switch (actionType) {
    case "createBanner": {
      let parsedData;
      try {
        parsedData = bannerFormSchema.parse(
          await serverValidateCreate(formData, {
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
      const banner = await createBanner(result.data);
      return redirect(`/admin/cms/banners/${banner.id}`);
    }
    case "deleteBanner": {
      const id = Number(formData.get("id"));
      if (!Number.isInteger(id)) {
        throw new Response("Bad Request", { status: 400 });
      }
      await deleteBanner(id);
      return { ok: true };
    }
    default:
      throw new Response("Bad Request", { status: 400 });
  }
}

function bannerLabel(banner: { title: string | null; body: string }) {
  return banner.title || banner.body.slice(0, 60);
}

export default function AdminBanners({ loaderData }: Route.ComponentProps) {
  const { banners } = loaderData;
  const [deleteTarget, setDeleteTarget] = useState<{
    id: number;
    label: string;
  } | null>(null);
  const deleteFetcher = useFetcher<typeof action>();

  return (
    <div className="space-y-8">
      <h2 className="font-serif text-2xl font-bold">Banners</h2>

      {banners.length === 0 ? (
        <p className="text-gray-600">No banners yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b-2 border-black text-left">
                <th className="pb-2 pr-4">Banner</th>
                <th className="pb-2 pr-4">Shown to</th>
                <th className="pb-2 pr-4">Status</th>
                <th className="pb-2 pr-4">Dismissed by</th>
                <th className="pb-2 pr-4">Order</th>
                <th className="pb-2">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {banners.map((banner) => (
                <tr key={banner.id} className="border-b border-gray-200">
                  <td className="py-2 pr-4">
                    <TextLink to={`/admin/cms/banners/${banner.id}`}>
                      {bannerLabel(banner)}
                    </TextLink>
                  </td>
                  <td className="py-2 pr-4 text-sm text-gray-600">
                    {banner.audience === "everyone" ? "Everyone" : "Members"}
                  </td>
                  <td className="py-2 pr-4 text-sm">
                    {banner.status === "active" ? (
                      STATUS_LABELS[banner.status]
                    ) : (
                      <span className="text-gray-500">
                        {STATUS_LABELS[banner.status]}
                      </span>
                    )}
                  </td>
                  <td className="py-2 pr-4 text-sm text-gray-600">
                    {banner.dismissalCount}
                  </td>
                  <td className="py-2 pr-4 text-sm text-gray-600">
                    {banner.sortOrder}
                  </td>
                  <td className="py-2">
                    <Button
                      type="button"
                      className="text-sm bg-red-600 hover:bg-red-800"
                      onClick={() =>
                        setDeleteTarget({
                          id: banner.id,
                          label: bannerLabel(banner),
                        })
                      }
                    >
                      Delete
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div>
        <h3 className="font-bold text-lg mb-4">New Banner</h3>
        <BannerForm
          actionName="createBanner"
          submitLabel="Create"
          initialValues={bannerFormOptions.defaultValues}
        />
      </div>

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete banner?"
        description={
          <>
            Are you sure you want to delete{" "}
            <strong>{deleteTarget?.label}</strong>? This also removes the record
            of who dismissed it, and cannot be undone. To just hide it,
            deactivate it instead.
          </>
        }
        confirmLabel="Delete"
        destructive
        onConfirm={async () => {
          await deleteFetcher.submit(
            { _action: "deleteBanner", id: String(deleteTarget!.id) },
            { method: "post" },
          );
        }}
      />
    </div>
  );
}
