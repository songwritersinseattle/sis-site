import { AdminTitleBox } from "~/components/AdminTitleBox";
import { PageContent } from "~/components/PageContent";
import { readDbContext } from "~/lib/db-context";
import { getPublishedPage } from "~/lib/pages.server";
import { pageMeta } from "~/lib/pageMeta";
import { Route } from "./+types/page";

export async function loader({ params, context }: Route.LoaderArgs) {
  const page = await getPublishedPage(context.get(readDbContext), params.id!);

  if (!page) {
    throw new Response("Not Found", { status: 404 });
  }

  return { page };
}

export function meta({ loaderData, location }: Route.MetaArgs) {
  if (!loaderData?.page) {
    return [{ title: "Page Not Found" }];
  }

  return pageMeta({
    title: loaderData.page.title,
    path: location.pathname,
  });
}

export default function Page({ loaderData }: Route.ComponentProps) {
  const { page } = loaderData;

  return (
    <>
      <AdminTitleBox
        type="Page"
        title={page.title}
        adminPath={`/admin/cms/pages/${page.id}`}
      />
      <PageContent page={page} />
    </>
  );
}
