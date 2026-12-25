import { getPublishedPage } from "~/lib/pages.server";
import { userContext } from "~/lib/auth-context";
import { getAbility } from "~/lib/ability.server";
import { toCurrentUserResponseData } from "~/lib/current-user-response";
import HomeHero from "~/components/home/HomeHero";
import HomeBanners from "~/components/home/HomeBanners";
import { getActiveBannersForUser } from "~/lib/banners.server";
import { readDbContext } from "~/lib/db-context";
import { CalendarFeedSubscribe } from "~/components/events/browse/CalendarFeedSubscribe";
import { EventsCalendar } from "~/components/events/browse/EventsCalendar";
import { EventsToolbar } from "~/components/events/browse/EventsToolbar";
import { ShowFilter } from "~/components/events/browse/ShowFilter";
import { TextLink } from "~/components/ui/TextLink";
import { Heading2 } from "~/components/ui/Typography";
import {
  loadEventFilters,
  loadEventsCalendar,
} from "~/lib/events/eventsCalendar.server";
import { SHOW_PARAM } from "~/lib/events/showFilter";
import HomeCtaCards from "~/components/home/HomeCtaCards";
import type { ShouldRevalidateFunctionArgs } from "react-router";
import { Route } from "./+types/home";
import HomeMemberIntro from "~/components/home/HomeMemberIntro";
import CompleteProfilePrompt from "~/components/profile/CompleteProfilePrompt";
import { pageMeta } from "~/lib/pageMeta";

export async function loader({ request, context }: Route.LoaderArgs) {
  const authUser = context.get(userContext);

  // None of these depend on each other, so run them together rather than
  // paying for each database round trip in turn.
  const [page, banners, eventFilters, calendar] = await Promise.all([
    getPublishedPage(context.get(readDbContext), "index"),
    getActiveBannersForUser(context.get(readDbContext), authUser),
    loadEventFilters(request, authUser?.id),
    loadEventsCalendar(request, authUser?.id),
  ]);

  if (!page) {
    throw new Response("Not Found", { status: 404 });
  }

  // Only the vetted contract fields go to the client (see
  // ~/routes/api/current-user.ts) — never the raw `user` row, which also
  // carries stripeCustomerId, banReason, emailVerified, and timestamps.
  const currentUser = authUser
    ? toCurrentUserResponseData(authUser, await getAbility(context))
    : null;

  return { page, currentUser, banners, eventFilters, calendar };
}

/**
 * React Router skips revalidating after an action that returned a 4xx, but a
 * banner dismissal that comes back 409 (already dismissed in another tab) or
 * 400 (it has since ended) still means that banner shouldn't be on screen —
 * so refresh the list after any dismissal rather than leave it showing.
 */
export function shouldRevalidate({
  formAction,
  defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs) {
  if (formAction?.startsWith("/api/banners/")) return true;
  return defaultShouldRevalidate;
}

export function meta({ loaderData }: Route.MetaArgs) {
  return pageMeta({ title: loaderData?.page.title, path: "/" });
}

export default function Home({ loaderData }: Route.ComponentProps) {
  const { page, currentUser, banners, eventFilters, calendar } = loaderData;
  const { isLoggedIn, categories, calendarFeedUrl } = eventFilters;

  return (
    <>
      {currentUser ? (
        <HomeMemberIntro currentUser={currentUser} />
      ) : (
        <HomeHero />
      )}

      <HomeBanners banners={banners} />

      {currentUser && <CompleteProfilePrompt currentUser={currentUser} />}

      <section className="mb-16 space-y-4">
        <Heading2>Events</Heading2>
        <EventsToolbar
          categories={categories}
          filters={isLoggedIn && <ShowFilter />}
          filterParams={[SHOW_PARAM]}
          actions={
            isLoggedIn && <CalendarFeedSubscribe feedUrl={calendarFeedUrl} />
          }
        />
        <EventsCalendar data={calendar} calendarPath="/" />
        <p>
          <TextLink to="/events/upcoming" className="font-semibold">
            See all upcoming events →
          </TextLink>
        </p>
      </section>

      <div
        className="prose prose-lg max-w-2xl mx-auto text-center mb-16"
        dangerouslySetInnerHTML={{ __html: page.html }}
      />

      <HomeCtaCards loggedIn={!!currentUser} />
    </>
  );
}
