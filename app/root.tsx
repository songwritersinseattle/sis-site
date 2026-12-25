import { useEffect } from "react";
import {
  Link,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useLoaderData,
  useLocation,
  useNavigation,
} from "react-router";
import { ProgressProvider, useProgress } from "@bprogress/react";
import NavigationBar from "~/components/NavigationBar";
import { readDbContext } from "~/lib/db-context";
import { getNavigation } from "~/lib/navigation.server";
import type { Route } from "./+types/root";
import "~/styles/global.css";
import FourCultureLogo from "~/images/4culture-logo.svg";
import { TanStackDevtools } from "@tanstack/react-devtools";
import { formDevtoolsPlugin } from "@tanstack/react-form-devtools";
import {
  authMiddleware,
  accountSetupMiddleware,
  readOnlyWhileImpersonatingMiddleware,
} from "~/lib/auth-middleware";
import { AccountSetupRedirect } from "~/components/AccountSetupRedirect";
import { AppAbilityProvider } from "~/components/auth/AppAbility";
import { ImpersonationBanner } from "~/components/ImpersonationBanner";
import { externalLinkProps, LinkLabel } from "~/lib/external-link";

const FACEBOOK_URL = "https://www.facebook.com/songwritersinseattle";
const INSTAGRAM_URL = "https://www.instagram.com/sis_songwriters/";
const MEETUP_URL = "https://www.meetup.com/songwritersinseattle";
const FOUR_CULTURE_URL = "https://www.4culture.org";

export const middleware = [
  authMiddleware,
  readOnlyWhileImpersonatingMiddleware,
  accountSetupMiddleware,
];

export async function loader({ context }: Route.LoaderArgs) {
  return { navigation: await getNavigation(context.get(readDbContext)) };
}

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="UTF-8" />
        <link rel="icon" type="image/png" href="/favicon.png" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        <Links />
      </head>
      <body className="font-sans-serif bg-light-grey text-almost-black">
        {children}
        <ScrollRestoration />
        <Scripts />
        <TanStackDevtools plugins={[formDevtoolsPlugin()]} />
      </body>
    </html>
  );
}

function NavigationProgress() {
  const navigation = useNavigation();
  const { start, stop } = useProgress();

  useEffect(() => {
    if (navigation.state !== "idle") {
      start();
    } else {
      stop();
    }
  }, [navigation.state, start, stop]);

  return null;
}

export default function Root() {
  const { navigation } = useLoaderData<typeof loader>();
  const location = useLocation();
  // Every link in the nav bar redirects right back to /account-setup for a
  // user who hasn't completed setup (accountSetupMiddleware), so showing it
  // there would just be a maze of dead-end links — that page has its own
  // explicit "Log out" link instead.
  const hideNavigationBar = location.pathname === "/account-setup";

  return (
    <AppAbilityProvider>
      <ProgressProvider
        color="var(--color-almost-black)"
        height="3px"
        options={{ showSpinner: false }}
      >
        <NavigationProgress />
        <AccountSetupRedirect />
        <ImpersonationBanner />
        {!hideNavigationBar && <NavigationBar navigation={navigation} />}
        <main className="mt-10">
          <Outlet />
        </main>
        <footer className="ml-auto mr-auto max-w-335 mt-40 mb-40 prose prose-lg px-5">
          <h2 className="font-serif font-bold text-4xl mb-5">
            Songwriters in Seattle
          </h2>
          <p>
            Songwriters in Seattle supports the community of Pacific Northwest
            independent artists through events that foster creative development,
            collaboration, music education, and performance.
          </p>
          <div className="flex">
            <div className="grow">
              <div className="grid grid-rows-5 grid-flow-col w-fit gap-y-2 gap-x-20">
                <Link to="/">Home</Link>
                <Link to="/faq">FAQ</Link>
                <Link to="/events">Events</Link>
                <Link to="/showcases">Perform</Link>
                <Link to="/donations">Donations</Link>
                <Link to={FACEBOOK_URL} {...externalLinkProps(FACEBOOK_URL)}>
                  <LinkLabel href={FACEBOOK_URL}>Facebook</LinkLabel>
                </Link>
                <Link to={INSTAGRAM_URL} {...externalLinkProps(INSTAGRAM_URL)}>
                  <LinkLabel href={INSTAGRAM_URL}>Instagram</LinkLabel>
                </Link>
                <Link to={MEETUP_URL} {...externalLinkProps(MEETUP_URL)}>
                  <LinkLabel href={MEETUP_URL}>Meetup</LinkLabel>
                </Link>
                <Link to="/privacy">Privacy Policy</Link>
              </div>
            </div>
            <div>
              <Link
                to={FOUR_CULTURE_URL}
                {...externalLinkProps(FOUR_CULTURE_URL)}
              >
                <p className="text-center mt-0 mb-2">Sponsored by</p>
                <img
                  src={FourCultureLogo}
                  alt="4Culture"
                  className="h-40 mb-0 mt-2"
                />
              </Link>
            </div>
          </div>
        </footer>
      </ProgressProvider>
    </AppAbilityProvider>
  );
}

export function meta() {
  return [
    { title: "Songwriters in Seattle" },
    { property: "og:title", content: "Songwriters in Seattle" },
    { property: "og:type", content: "website" },
    { property: "og:locale", content: "en_US" },
    { property: "og:site_name", content: "Songwriters in Seattle" },
    { name: "twitter:card", content: "summary" },
  ];
}
