import { getAbility } from "~/lib/ability.server";
import { omitOnlineDetails } from "~/lib/events/onlineDetails";
import { and, eq } from "drizzle-orm";
import { redirect } from "react-router";
import { readDbContext } from "~/lib/db-context";
import { eventSeries } from "~/lib/db/schema";
import { getCategoryFields } from "~/lib/events/categoryFields.server";
import { userContext } from "~/lib/auth-context";
import TierApplicationForm from "~/components/TierApplicationForm";
import { Route } from "./+types/showcases";
import { CollapsibleSection } from "~/components/ui/CollapsibleSection";
import { Box } from "~/components/ui/Box";
import { resolveUpcomingSeriesDates } from "~/lib/events/upcomingSeriesDates.server";
import { attachAvailability } from "~/lib/events/seriesAvailability.server";
import { handleTierApplicationAction } from "~/lib/events/tierApplicationAction.server";
import { SHOWCASE_CATEGORY_SLUG } from "~/lib/events/tierSlugs";
import { pageMeta } from "~/lib/pageMeta";
import { findCategoryBySlug } from "~/lib/repositories/eventCategories.server";

export async function loader({ context }: Route.LoaderArgs) {
  const db = context.get(readDbContext);
  const showcaseCategory = await findCategoryBySlug(db, SHOWCASE_CATEGORY_SLUG);

  const seriesWithDates = showcaseCategory
    ? await resolveUpcomingSeriesDates(
        and(
          eq(eventSeries.categoryId, showcaseCategory.id),
          eq(eventSeries.isPublic, true),
        ),
      )
    : [];

  // All series above share the showcase category, so their custom fields are shared too.
  const seriesCategoryFields = await getCategoryFields(
    showcaseCategory?.id ?? null,
  );

  const showcaseSeriesData = await attachAvailability(seriesWithDates);
  const currentUser = context.get(userContext);

  return {
    showcaseSeriesData: omitOnlineDetails(showcaseSeriesData),
    seriesCategoryFields,
    userId: currentUser?.id ?? null,
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const currentUser = context.get(userContext);
  if (!currentUser) {
    return redirect(`/login?redirect=${encodeURIComponent("/showcases")}`);
  }
  return handleTierApplicationAction(
    request,
    currentUser.id,
    await getAbility(context),
  );
}

export function meta(_args: Route.MetaArgs) {
  return pageMeta({ title: "Showcase Roster Requests", path: "/showcases" });
}

export default function ShowcasesPage({ loaderData }: Route.ComponentProps) {
  return (
    <>
      <h1 className="text-3xl font-bold mb-6">Perform at an SiS Showcase</h1>

      <div className="prose prose-lg max-w-none">
        <p>
          Songwriters in Seattle's showcase performances are a great way to
          share your music with the community. Showcases fill the gap between
          playing at an open mic and playing a full set at a show. At a
          showcase, you'll get a slot of roughly 20-30 minutes (depending on the
          venue) to perform several of your original songs.
        </p>

        <p>To sign up to perform at a showcase, please use the form below!</p>
      </div>

      <Box variant="secondary" className="my-6">
        <TierApplicationForm
          seriesList={loaderData.showcaseSeriesData}
          seriesCategoryFields={loaderData.seriesCategoryFields}
          userId={loaderData.userId}
        />
      </Box>

      <div className="my-6">
        <CollapsibleSection title="What's expected of me as a showcase performer?">
          <div className="prose max-w-none pl-6">
            <p>
              Generally, slots on a showcase roster are 25-30 minutes long
              consisting of your original music and are often booked months in
              advance. It is also recommended that you have a promotional photo,
              music website, and are able to bring at least 3-5 people to a
              performance before you sign up for a slot.
            </p>
            <p>
              We do not require the sale of tickets or expect big crowds, but it
              is typical for performers to bring at least 3-5 people, and we end
              up with energetic evenings and happy venues.
            </p>
          </div>
        </CollapsibleSection>
      </div>

      <div className="my-6">
        <CollapsibleSection
          title="How many showcases can I sign up for? How often can I play in
            showcases?"
        >
          <div className="prose max-w-none pl-6">
            <p>
              From the <a href="/faq">SiS FAQ</a> (updated 8/5/2023):
            </p>
            <p>
              A: In order to allow the most people an opportunity to play in our
              showcases, we hold performers to the following guidelines:
            </p>
            <ol>
              <li>
                No more than one performance at a particular venue per 6-month
                period (twice per year). So on one month, off five months, and
              </li>
              <li>
                No more than one performance per month across any/all of our
                showcase venues. Not just calendar time, but 30-ish days. So no
                "end of month at Peace of Mind Brewing, then early next month at
                Couth Buzzard" performance scheduling.
              </li>
            </ol>

            <p>
              It is preferred if you request dates that fit to these guidelines,
              but if you submit something that doesn't match the guidelines, we
              will work with you to find dates that fit.
            </p>

            <p>
              <strong>Exception:</strong> If you fill in as a last minute
              substitute for a performer who cancels, that does not count in the
              timing policy above for consideration of showcase requests.
            </p>
          </div>
        </CollapsibleSection>
      </div>
    </>
  );
}
