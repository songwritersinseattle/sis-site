import { userContext } from "~/lib/auth-context";
import {
  getUserPaymentsWithEvents,
  type UserPaymentWithEvent,
} from "~/lib/events/payments.server";
import { paymentStatusLabel } from "~/lib/events/display";
import { formatCents } from "~/lib/money";
import { Box } from "~/components/ui/Box";
import { TextLink } from "~/components/ui/TextLink";
import { Route } from "./+types/payments";

export function meta() {
  return [
    { title: "Payment history – Songwriters in Seattle" },
    { name: "robots", content: "noindex" },
  ];
}

export async function loader({ context }: Route.LoaderArgs) {
  const user = context.get(userContext)!;
  const payments = await getUserPaymentsWithEvents(user.id);
  return { payments };
}

// Matches payments.server.ts's RECEIPT_ELIGIBLE_STATUSES — only a payment
// that actually captured money via Stripe has a hosted receipt to link to.
function hasReceipt(payment: UserPaymentWithEvent): boolean {
  return (
    // Cash/check payments an organizer recorded by hand have no Stripe receipt.
    payment.method === "stripe" &&
    (payment.status === "succeeded" ||
      payment.status === "refunded" ||
      payment.status === "partially_refunded")
  );
}

export default function MyAccountPayments({
  loaderData,
}: Route.ComponentProps) {
  const { payments } = loaderData;

  return (
    <>
      <div className="prose prose-lg prose-sis-red prose-headings:font-serif mb-6">
        <h2>Payment history</h2>
      </div>

      {payments.length === 0 ? (
        <p className="text-gray-500">
          You haven&rsquo;t made any payments yet.
        </p>
      ) : (
        <Box>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b-2 border-black text-left">
                  <th className="pb-2 pr-4">Date</th>
                  <th className="pb-2 pr-4">Event</th>
                  <th className="pb-2 pr-4">Tier</th>
                  <th className="pb-2 pr-4">Amount</th>
                  <th className="pb-2 pr-4">Status</th>
                  <th className="pb-2">
                    <span className="sr-only">Receipt</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {payments.map((payment) => (
                  <tr
                    key={payment.paymentId}
                    className="border-b border-gray-200"
                  >
                    <td className="py-2 pr-4">
                      {new Date(payment.createdAt).toLocaleDateString()}
                    </td>
                    <td className="py-2 pr-4">
                      <TextLink to={`/events/${payment.eventId}`}>
                        {payment.title}
                      </TextLink>
                    </td>
                    <td className="py-2 pr-4">{payment.tierName}</td>
                    <td className="py-2 pr-4">{formatCents(payment.amount)}</td>
                    <td className="py-2 pr-4">
                      {paymentStatusLabel(payment.status)}
                      {payment.method !== "stripe" && ` (${payment.method})`}
                    </td>
                    <td className="py-2">
                      {hasReceipt(payment) && (
                        <TextLink
                          to={`/my-account/payments/${payment.paymentId}/receipt`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          View receipt
                        </TextLink>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Box>
      )}
    </>
  );
}
