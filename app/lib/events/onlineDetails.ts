import z from "zod";
import type { EffectiveEventInfo } from "~/lib/events/effectiveEventInfo";

/**
 * The join link and instructions for a virtual or hybrid event (#387).
 * Deliberately kept off public pages: a link anyone can read invites
 * Zoom-bombing, so it's only handed to people who are confirmed attendees
 * or can manage the event (the `read` `OnlineDetails` rule built in
 * eventAbility.server.ts).
 */
export type OnlineDetails = {
  url: string | null;
  instructions: string | null;
};

/** Only http(s) links are allowed — anything else (e.g. `javascript:`) would be unsafe to render as an href. */
export function isHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

/** Form codec for an optional join URL: "" ↔ null, anything else must be an http(s) URL. */
export const onlineUrlCodec = z.codec(
  z.string().optional(),
  z.string().nullable(),
  {
    decode: (raw, ctx) => {
      const trimmed = raw?.trim();
      if (!trimmed) return null;
      if (!isHttpUrl(trimmed)) {
        ctx.issues.push({
          code: "invalid_format",
          format: "url",
          input: raw ?? "",
          message: "Join link must be a valid http:// or https:// URL",
        });
        return z.NEVER;
      }
      return trimmed;
    },
    encode: (value) => value ?? "",
  },
);

/** The event's join details, or null if it isn't an online event. */
export function onlineDetailsFromEffective(
  effective: Pick<EffectiveEventInfo, "onlineUrl" | "onlineInstructions">,
): OnlineDetails | null {
  const url = effective.onlineUrl?.trim() || null;
  const instructions = effective.onlineInstructions?.trim() || null;
  if (!url && !instructions) return null;
  return { url, instructions };
}

type OnlineKey = "onlineUrl" | "onlineInstructions";

export type WithoutOnlineDetails<T> = T extends Date
  ? T
  : T extends (infer U)[]
    ? WithoutOnlineDetails<U>[]
    : T extends object
      ? {
          [
            K in keyof T as K extends OnlineKey ? never : K
          ]: WithoutOnlineDetails<T[K]>;
        }
      : T;

/**
 * Recursively drops the join details from an event/series/effective-info
 * object (or anything containing them, e.g. a series with its upcoming
 * event rows). Loaders that return these to the browser must run them
 * through this: the page ships the whole object, so leaving the fields on
 * would hand the link to every visitor regardless of what the UI renders.
 */
export function omitOnlineDetails<T>(value: T): WithoutOnlineDetails<T> {
  if (Array.isArray(value)) {
    return value.map(omitOnlineDetails) as WithoutOnlineDetails<T>;
  }
  if (
    value !== null &&
    typeof value === "object" &&
    Object.getPrototypeOf(value) === Object.prototype
  ) {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => key !== "onlineUrl" && key !== "onlineInstructions")
        .map(([key, v]) => [key, omitOnlineDetails(v)]),
    ) as WithoutOnlineDetails<T>;
  }
  return value as WithoutOnlineDetails<T>;
}
