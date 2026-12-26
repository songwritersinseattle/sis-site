import { InferSelectModel } from "drizzle-orm";
import { categoryFields } from "~/lib/db/schema";
import type { ReactNode } from "react";
import { Box } from "~/components/ui/Box";
import { LocationDisplay } from "./LocationDisplay";
import { Markdown } from "~/components/ui/Markdown";
import { Heading1, Heading2 } from "~/components/ui/Typography";
import { describeRRule } from "~/lib/events/schedule";
import type { LocationValue } from "~/lib/events/location";
import type { EffectiveEventInfo } from "~/lib/events/effectiveEventInfo";
import type { EventHost } from "~/lib/events/hosts.server";

type CategoryField = InferSelectModel<typeof categoryFields>;

export default function SeriesInfoBox({
  event,
  imageUrl = null,
  hosts = [],
  seriesCategoryFields = [],
  performerCapacity = null,
  actions,
  footer,
}: {
  event: EffectiveEventInfo;
  /** The banner shown across the top (see ~/lib/events/banners.server). */
  imageUrl?: string | null;
  hosts?: EventHost[];
  seriesCategoryFields?: CategoryField[];
  /**
   * Max performers to display. Passed in rather than read off `event` because
   * the number that applies depends on which date is in view: an individual
   * event can override the series default, and only the caller knows whether
   * it's showing a whole series or one occurrence.
   */
  performerCapacity?: number | null;
  actions?: ReactNode;
  footer?: ReactNode;
}) {
  const customValues = (event.customFields ?? {}) as Record<
    string,
    string | null
  >;

  return (
    <Box imageUrl={imageUrl} footer={footer}>
      <div className="flex">
        <div className="grow">
          <Heading1>{event.title}</Heading1>
          {event.rrule && <p>{describeRRule(event.rrule)}</p>}
        </div>
        <div className="mx-3">
          <LocationDisplay location={event.location as LocationValue} />
        </div>
        {actions && <div>{actions}</div>}
      </div>

      {hosts.length > 0 && (
        <>
          <hr className="my-4" />
          <Heading2 className="mb-3">
            {hosts.length === 1 ? `Host: ${hosts[0].name}` : "Hosts"}
          </Heading2>
          <div className="space-y-4">
            {hosts.map((host) => (
              <div key={host.userId} className="flow-root">
                {hosts.length > 1 && <p className="font-bold">{host.name}</p>}
                {host.image && (
                  <img
                    src={host.image}
                    alt={host.name}
                    className="float-left w-32 h-32 object-cover border-2 border-black mr-4 mb-2"
                  />
                )}
                {host.bio && <Markdown content={host.bio} />}
              </div>
            ))}
          </div>
        </>
      )}

      {(performerCapacity !== null || seriesCategoryFields.length > 0) && (
        <>
          <hr className="my-4 clear-both" />
          {performerCapacity !== null && (
            <p className="mb-2">
              <b>Max performers:</b> {performerCapacity}
            </p>
          )}
          {seriesCategoryFields.map((field) => {
            const value = customValues[field.slug];
            if (!value) return null;
            return (
              <p key={field.id} className="mb-2">
                <b>{field.label}:</b> {value}
              </p>
            );
          })}
        </>
      )}
    </Box>
  );
}
