import { getAbility } from "~/lib/ability.server";
import { Link } from "react-router";
import { userContext } from "~/lib/auth-context";
import { readDbContext } from "~/lib/db-context";
import { formatShortDate } from "~/lib/dateFormat";
import { createExcerpt, truncateWords } from "~/lib/excerpt";
import {
  listClassifiedCategoriesWithOpenAdCounts,
  listOpenClassifiedAds,
} from "~/lib/classifieds.server";
import { pageMeta } from "~/lib/pageMeta";
import { Box } from "~/components/ui/Box";
import { Heading1 } from "~/components/ui/Typography";
import { ButtonLink } from "~/components/ui/Button";
import { TextLink } from "~/components/ui/TextLink";
import { ClassifiedAdCard } from "./components/ClassifiedAdCard";
import { Route } from "./+types/index";

const EXCERPT_WORDS = 40;

export function meta(_args: Route.MetaArgs) {
  return [
    ...pageMeta({ title: "Classifieds", path: "/classifieds" }),
    { name: "robots", content: "noindex" },
  ];
}

/**
 * Members browse open ads, newest first, optionally narrowed to one category
 * (`?category=<id>`). Logged-out visitors get only the categories with their
 * open-ad counts and a login prompt, the same as comment threads on events
 * (#478): ads themselves are never sent to them.
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const db = context.get(readDbContext);
  const viewer = context.get(userContext);
  const categories = await listClassifiedCategoriesWithOpenAdCounts(db);

  if (!viewer) {
    return {
      isLoggedIn: false as const,
      categories,
      selectedCategoryId: null,
      ads: [],
      currentPage: 1,
      totalPages: 1,
    };
  }

  const params = new URL(request.url).searchParams;
  const requestedCategory = Number(params.get("category"));
  // An unknown or malformed category is treated as no filter.
  const selectedCategoryId =
    categories.find((c) => c.id === requestedCategory)?.id ?? null;
  const page = parseInt(params.get("page") ?? "1", 10);

  const ability = await getAbility(context);
  const { ads, currentPage, totalPages } = await listOpenClassifiedAds(db, {
    categoryId: selectedCategoryId,
    page: Number.isNaN(page) ? 1 : page,
  });

  return {
    isLoggedIn: true as const,
    categories,
    selectedCategoryId,
    ads: ads.map(({ description, createdAt, posterId, ...ad }) => ({
      ...ad,
      excerpt: truncateWords(
        createExcerpt(description).replace(/\s+/g, " ").trim(),
        EXCERPT_WORDS,
      ),
      postedOn: formatShortDate(createdAt),
      isOwn: ability.canOne("manage", "ClassifiedAd", { posterId }),
    })),
    currentPage,
    totalPages,
  };
}

function pageHref(categoryId: number | null, page: number) {
  const params = new URLSearchParams();
  if (categoryId !== null) params.set("category", String(categoryId));
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `/classifieds?${query}` : "/classifieds";
}

function CategoryFilter({
  categories,
  selectedCategoryId,
}: Pick<
  Route.ComponentProps["loaderData"],
  "categories" | "selectedCategoryId"
>) {
  const total = categories.reduce((sum, c) => sum + c.adCount, 0);
  const chip = (active: boolean) =>
    `px-3 py-1 rounded-full border-2 border-black text-sm ${
      active ? "bg-black text-white" : "hover:bg-gray-100"
    }`;
  return (
    <nav aria-label="Filter by category" className="flex flex-wrap gap-2">
      <Link
        to={pageHref(null, 1)}
        className={chip(selectedCategoryId === null)}
        aria-current={selectedCategoryId === null ? "page" : undefined}
      >
        All ({total})
      </Link>
      {categories.map((category) => (
        <Link
          key={category.id}
          to={pageHref(category.id, 1)}
          className={chip(selectedCategoryId === category.id)}
          aria-current={selectedCategoryId === category.id ? "page" : undefined}
        >
          {category.name} ({category.adCount})
        </Link>
      ))}
    </nav>
  );
}

function LoggedOutPrompt({
  categories,
}: Pick<Route.ComponentProps["loaderData"], "categories">) {
  return (
    <div className="space-y-6">
      <Box variant="secondary">
        <div className="space-y-2">
          <p>
            Classified ads are for members.{" "}
            <TextLink to="/login?redirect=%2Fclassifieds">Log in</TextLink> to
            browse and post them.
          </p>
        </div>
      </Box>
      {categories.length > 0 && (
        <ul className="list-none p-0 space-y-1">
          {categories.map((category) => (
            <li key={category.id}>
              {category.name}:{" "}
              <span className="text-gray-600">
                {category.adCount} open {category.adCount === 1 ? "ad" : "ads"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function ClassifiedsIndex({ loaderData }: Route.ComponentProps) {
  const {
    isLoggedIn,
    categories,
    selectedCategoryId,
    ads,
    currentPage,
    totalPages,
  } = loaderData;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <Heading1 className="mb-0">Classifieds</Heading1>
        {isLoggedIn && (
          <ButtonLink to="/classifieds/new" size="sm">
            Post an ad
          </ButtonLink>
        )}
      </div>

      {!isLoggedIn ? (
        <LoggedOutPrompt categories={categories} />
      ) : (
        <>
          {categories.length >= 2 && (
            <CategoryFilter
              categories={categories}
              selectedCategoryId={selectedCategoryId}
            />
          )}

          {ads.length === 0 ? (
            <p className="text-gray-600">
              No open ads here yet.{" "}
              <TextLink to="/classifieds/new">Post the first one.</TextLink>
            </p>
          ) : (
            <div className="space-y-4">
              {ads.map((ad) => (
                <ClassifiedAdCard key={ad.id} ad={ad} />
              ))}
            </div>
          )}

          {totalPages > 1 && (
            <div className="flex justify-between items-center pt-4">
              <div>
                {currentPage > 1 && (
                  <Link
                    to={pageHref(selectedCategoryId, currentPage - 1)}
                    className="px-4 py-2 bg-sis-red text-white rounded hover:bg-opacity-90"
                  >
                    ← Previous
                  </Link>
                )}
              </div>
              <div className="text-center">
                Page {currentPage} of {totalPages}
              </div>
              <div>
                {currentPage < totalPages && (
                  <Link
                    to={pageHref(selectedCategoryId, currentPage + 1)}
                    className="px-4 py-2 bg-sis-red text-white rounded hover:bg-opacity-90"
                  >
                    Next →
                  </Link>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
