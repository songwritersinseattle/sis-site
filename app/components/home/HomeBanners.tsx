import { Cross2Icon, ExclamationTriangleIcon } from "@radix-ui/react-icons";
import type { ReactNode } from "react";
import { useFetcher } from "react-router";
import { Box } from "~/components/ui/Box";
import { Markdown } from "~/components/ui/Markdown";
import type { HomeBanner } from "~/lib/banners.server";

const BOX_VARIANT = { info: "secondary", warning: "warning" } as const;

/**
 * One banner's box, without any dismiss behavior — also what the admin
 * banner form previews. `action` is the dismiss control, when there is one.
 */
export function BannerBox({
  banner,
  action,
  className,
}: {
  banner: Pick<HomeBanner, "title" | "body" | "variant">;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <Box variant={BOX_VARIANT[banner.variant]} className={className}>
      <div className="flex items-start gap-3">
        {banner.variant === "warning" && (
          <ExclamationTriangleIcon
            aria-hidden
            className="mt-0.5 h-10 w-10 shrink-0 text-yellow-700"
          />
        )}
        <div className="min-w-0 flex-1">
          {banner.title && (
            <h2 className="font-serif text-2xl font-bold mb-4">
              {banner.title}
            </h2>
          )}
          <Markdown content={banner.body} />
        </div>
        {action}
      </div>
    </Box>
  );
}

function HomeBannerItem({ banner }: { banner: HomeBanner }) {
  const fetcher = useFetcher();

  // Hide immediately while the dismissal is in flight; the loader
  // revalidation after the action then drops it for good.
  if (fetcher.formData) return null;

  return (
    <BannerBox
      banner={banner}
      className="mb-8"
      action={
        banner.dismissible && (
          <fetcher.Form
            method="post"
            action={`/api/banners/${banner.id}/dismiss`}
            className="shrink-0"
          >
            <button
              type="submit"
              aria-label="Dismiss"
              title="Dismiss"
              className="p-1 hover:bg-black/10"
            >
              <Cross2Icon aria-hidden />
            </button>
          </fetcher.Form>
        )
      }
    />
  );
}

export default function HomeBanners({ banners }: { banners: HomeBanner[] }) {
  return (
    <>
      {banners.map((banner) => (
        <HomeBannerItem key={banner.id} banner={banner} />
      ))}
    </>
  );
}
