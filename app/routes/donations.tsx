import ClientOnly from "~/components/ClientOnly";
import DonationForm from "~/components/DonationForm";
import { createDonationIntent } from "~/lib/donations.server";
import { env } from "~/lib/env";
import { pageMeta } from "~/lib/pageMeta";
import { Route } from "./+types/donations";

export async function loader(_args: Route.LoaderArgs) {
  return { stripePublishableKey: env.STRIPE_PUBLISHABLE_KEY ?? "" };
}

export async function action({ request }: Route.ActionArgs) {
  const formData = await request.formData();
  const amount = Number(formData.get("amount"));
  const email = String(formData.get("email") ?? "");

  const result = await createDonationIntent(amount, email);
  if ("error" in result) return result;

  return { clientSecret: result.clientSecret };
}

export function meta(_args: Route.MetaArgs) {
  return pageMeta({ title: "Donations", path: "/donations" });
}

export default function DonationsPage({ loaderData }: Route.ComponentProps) {
  return (
    <>
      <div className="flex justify-center mb-6">
        <ClientOnly>
          <DonationForm
            stripePublishableKey={loaderData.stripePublishableKey}
          />
        </ClientOnly>
      </div>
      <div className="prose prose-lg max-w-none">
        <p>
          Please support our non-profit 501(c)3 mission of educating musicians
          and enriching the culture of the Pacific NW region by donating to
          Songwriters in Seattle. SiS is an all volunteer organization, so money
          does not go to individuals, but rather benefits all who participate.
          Your generous donations are used for:
        </p>
        <ul>
          <li>
            Educational events (venues, guest speakers, equipment rental, etc.)
          </li>
          <li>
            Promotions for those events and the group as a whole (flyers, biz
            cards, banners, stickers, etc.)
          </li>
          <li>
            Working capital for commercial projects to help raise additional
            funds (SiS logo/branded merchandise - i.e. shirts, hats, mugs, etc.)
          </li>
          <li>Music industry professional education and conferences</li>
          <li>Research and event coordination staff</li>
          <li>Administrative and business maintenance costs</li>
        </ul>
        <p>
          Gifts to Songwriters in Seattle are tax deductible as a charitable
          donation to a 501(c)3 non-profit organization. Donations over $10 are
          eligible to receive a letter acknowledging your tax deductible gift
          with our EIN number included – please send your mailing address to{" "}
          <a href="mailto:donations@songwritersinseattle.com">
            donations@songwritersinseattle.com
          </a>
          .
        </p>
        <p>
          Songwriters in Seattle is considered a qualifying charity in the IRS
          Publication 78 Cumulative List of Organizations eligible to receive
          tax deductible charitable contributions, see:{" "}
          <a href="http://www.irs.gov/Charities-&-Non-Profits/Exempt-Organizations-Select-Check">
            IRS Exempt Organizations Select Check Tool
          </a>
          .
        </p>
        <p>
          <strong>Thank you for your support!</strong>
        </p>
      </div>
    </>
  );
}
