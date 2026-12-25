import type L from "leaflet";

/**
 * Fixes Leaflet's default marker icon resolution, which breaks under
 * bundlers (the relative asset URLs baked into leaflet's default icon
 * options don't survive Vite's bundling) by pointing at unpkg's CDN
 * instead. Idempotent — safe to call once per `leaflet` module instance.
 */
export function fixLeafletIconUrls(leaflet: typeof L) {
  delete (leaflet.Icon.Default.prototype as unknown as Record<string, unknown>)
    ._getIconUrl;
  leaflet.Icon.Default.mergeOptions({
    iconRetinaUrl:
      "https://unpkg.com/leaflet@1.9/dist/images/marker-icon-2x.png",
    iconUrl: "https://unpkg.com/leaflet@1.9/dist/images/marker-icon.png",
    shadowUrl: "https://unpkg.com/leaflet@1.9/dist/images/marker-shadow.png",
  });
}

/** Adds the app's standard OpenStreetMap tile layer to a Leaflet map. */
export function addOsmTileLayer(leaflet: typeof L, map: L.Map) {
  leaflet
    .tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution:
        '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
    })
    .addTo(map);
}
