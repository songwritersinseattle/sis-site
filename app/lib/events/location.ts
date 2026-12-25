import z from "zod";
import { GeoJSON2DPointSchema } from "zod-geojson";

/**
 * The canonical shape of the location JSON column on events/eventSeries: a
 * GeoJSON point feature with a display name, or null. Lives in lib (not in
 * the Leaflet picker component) because display components, routes, and
 * server code all consume it.
 */
export const locationSchema = z
  .object({
    type: z.literal("Feature"),
    geometry: GeoJSON2DPointSchema,
    properties: z.object({ name: z.string() }),
  })
  .nullable();

export type LocationValue = z.infer<typeof locationSchema>;
