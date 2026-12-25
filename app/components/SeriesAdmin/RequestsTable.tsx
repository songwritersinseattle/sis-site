import { useState } from "react";
import { LocalDateTime } from "~/components/LocalDateTime";
import { Tabs } from "radix-ui";
import { TabTrigger } from "~/components/ui/TabTrigger";
import { TextAnchor } from "~/components/ui/TextAnchor";
import { TextButton } from "~/components/ui/TextButton";
import type { RegistrationRequestDisplay } from "~/lib/events/display";
import { ApplicationDetailDialog } from "~/components/SeriesAdmin/ApplicationDetailDialog";

type Status = "pending" | "accepted" | "rejected";

type Props = {
  requests: RegistrationRequestDisplay[];
  title?: string;
  /**
   * Disables Approve in the detail dialog when the request's own tier is at
   * capacity — only meaningful in a single-event view. Omit in series/
   * cross-event views, which have no single capacity to check against.
   */
  isFull?: (req: RegistrationRequestDisplay) => boolean;
  /**
   * Whether the current viewer can approve/reject these requests (#181).
   * Always a function, even in a single-event view where every request
   * shares the same answer — a cross-event view (e.g. a series overview)
   * needs a real per-request check, since review rights are granted per
   * event and a viewer's mix of host/grant status can differ from one
   * request's event to the next.
   */
  canReview: (req: RegistrationRequestDisplay) => boolean;
  /**
   * A request's preferred date is always the date of the event it's tied to
   * (tierApplicationAction.server.ts sets it from the resolved event's own
   * `originalDate`) — worth its own column in a view spanning several
   * events/dates, but redundant on a single event's own page where every
   * row's preferred date is that same page's date. Defaults to true.
   */
  showPreferredDate?: boolean;
};

const TABS: { value: Status; label: string }[] = [
  { value: "pending", label: "Pending" },
  { value: "accepted", label: "Accepted" },
  { value: "rejected", label: "Rejected" },
];

export function RequestsTable({
  requests,
  title = "Requests",
  isFull,
  canReview,
  showPreferredDate = true,
}: Props) {
  const [selected, setSelected] = useState<RegistrationRequestDisplay | null>(
    null,
  );

  const countByStatus = {
    pending: requests.filter((r) => r.status === "pending").length,
    accepted: requests.filter((r) => r.status === "accepted").length,
    rejected: requests.filter((r) => r.status === "rejected").length,
  };

  const showEventLabel = requests.some((r) => r.eventLabel);
  const showTierName = requests.some((r) => r.tierName);

  // The requests shown here can span several approval-required tiers, each
  // with its own database-driven application fields — one column per
  // distinct slug seen across them, in first-seen order, rather than a
  // fixed set of columns (#171 follow-up).
  const answerColumns = [
    ...new Map(
      requests.flatMap((r) => r.answers.map((a) => [a.slug, a.label])),
    ).entries(),
  ].map(([slug, label]) => ({ slug, label }));

  return (
    <div>
      <h3 className="font-serif text-xl font-bold mb-4">{title}</h3>
      <Tabs.Root defaultValue="pending">
        <Tabs.List className="flex gap-0 border-b-2 border-black mb-4">
          {TABS.map(({ value, label }) => (
            <TabTrigger key={value} value={value}>
              {label} ({countByStatus[value]})
            </TabTrigger>
          ))}
        </Tabs.List>
        {TABS.map(({ value }) => {
          const filtered = requests.filter((r) => r.status === value);
          return (
            <Tabs.Content key={value} value={value}>
              {filtered.length === 0 ? (
                <p className="text-gray-500">No {value} requests.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-sm">
                    <thead>
                      <tr className="border-b-2 border-black text-left">
                        <th className="pb-2 pr-4">Name</th>
                        {showTierName && <th className="pb-2 pr-4">Tier</th>}
                        <th className="pb-2 pr-4">Email</th>
                        {showEventLabel && <th className="pb-2 pr-4">Event</th>}
                        <th className="pb-2 pr-4">URL</th>
                        <th className="pb-2 pr-4">Submitted</th>
                        {showPreferredDate && (
                          <th className="pb-2 pr-4">Preferred Date</th>
                        )}
                        {answerColumns.map((col) => (
                          <th key={col.slug} className="pb-2 pr-4">
                            {col.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.map((req) => (
                        <tr
                          key={req.id}
                          className="border-b border-gray-200 hover:bg-gray-50 cursor-pointer"
                          onClick={() => setSelected(req)}
                        >
                          <td className="py-2 pr-4">
                            <TextButton
                              className="text-left"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelected(req);
                              }}
                            >
                              {req.name}
                            </TextButton>
                          </td>
                          {showTierName && (
                            <td className="py-2 pr-4">{req.tierName ?? "—"}</td>
                          )}
                          <td className="py-2 pr-4">{req.email}</td>
                          {showEventLabel && (
                            <td className="py-2 pr-4">
                              {req.eventLabel ?? "—"}
                            </td>
                          )}
                          <td className="py-2 pr-4">
                            {req.url ? (
                              <TextAnchor
                                href={req.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {req.url}
                              </TextAnchor>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="py-2 pr-4">
                            <LocalDateTime value={req.createdAt} />
                          </td>
                          {showPreferredDate && (
                            <td className="py-2 pr-4">{req.preferredDate}</td>
                          )}
                          {answerColumns.map((col) => {
                            const answer = req.answers.find(
                              (a) => a.slug === col.slug,
                            );
                            return (
                              <td
                                key={col.slug}
                                className="py-2 pr-4 max-w-xs truncate"
                              >
                                {answer?.value ?? "—"}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Tabs.Content>
          );
        })}
      </Tabs.Root>
      <ApplicationDetailDialog
        req={selected}
        onOpenChange={(open) => !open && setSelected(null)}
        isFull={selected ? isFull?.(selected) : false}
        canReview={selected ? canReview(selected) : false}
      />
    </div>
  );
}
