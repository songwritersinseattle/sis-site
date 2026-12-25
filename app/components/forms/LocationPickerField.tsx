import "leaflet/dist/leaflet.css";
import "leaflet-control-geocoder/Control.Geocoder.css";
import type L from "leaflet";
import { useEffect, useId, useRef } from "react";
import ClientOnly from "~/components/ClientOnly";
import { useFieldContext } from "~/lib/field-context";
import { addOsmTileLayer, fixLeafletIconUrls } from "~/lib/leaflet-setup";

import { type LocationValue } from "~/lib/events/location";

const SEATTLE_CENTER: [number, number] = [47.6062, -122.3321];

function toLocation(
  lat: number,
  lng: number,
  name: string,
): NonNullable<LocationValue> {
  return {
    type: "Feature",
    // GeoJSON coordinates are [longitude, latitude]
    geometry: { type: "Point", coordinates: [lng, lat] },
    properties: { name },
  };
}

function LocationMap({
  value,
  onChange,
}: {
  value: LocationValue;
  onChange: (v: LocationValue) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const onChangeRef = useRef(onChange);
  const valueRef = useRef(value);
  // Keep the refs current for the long-lived Leaflet callbacks below. Declared
  // before the effects that read them so they're updated first.
  useEffect(() => {
    onChangeRef.current = onChange;
    valueRef.current = value;
  });

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    let mounted = true;

    (async () => {
      const L = (await import("leaflet")).default;
      const { geocoder, geocoders } = await import("leaflet-control-geocoder");

      if (!mounted || !containerRef.current) return;

      fixLeafletIconUrls(L);

      // GeoJSON stores [longitude, latitude]; Leaflet uses [latitude, longitude]
      const coords = valueRef.current?.geometry.coordinates;
      const center: [number, number] = coords
        ? [coords[1], coords[0]]
        : SEATTLE_CENTER;

      const map = L.map(containerRef.current).setView(center, 13);
      mapRef.current = map;

      addOsmTileLayer(L, map);

      if (coords) {
        markerRef.current = L.marker([coords[1], coords[0]]).addTo(map);
      }

      const photon = new geocoders.Photon();

      // Not chained: `on` is typed to return a plain Evented, with no `addTo`.
      const search = geocoder({ defaultMarkGeocode: false, geocoder: photon });
      search.on("markgeocode", (e) => {
        const { center: c, name } = e.geocode;
        if (markerRef.current) {
          markerRef.current.setLatLng(c);
        } else {
          markerRef.current = L.marker(c).addTo(map);
        }
        map.setView(c, 15);
        onChangeRef.current(toLocation(c.lat, c.lng, name));
      });
      search.addTo(map);

      map.on("click", async (e: L.LeafletMouseEvent) => {
        const { lat, lng } = e.latlng;
        if (markerRef.current) {
          markerRef.current.setLatLng([lat, lng]);
        } else {
          markerRef.current = L.marker([lat, lng]).addTo(map);
        }

        onChangeRef.current(
          toLocation(lat, lng, `${lat.toFixed(5)}, ${lng.toFixed(5)}`),
        );

        try {
          const results = await photon.reverse({ lat, lng }, 0);
          if (mounted && results.length > 0) {
            const { center: c, name } = results[0];
            onChangeRef.current(toLocation(c.lat, c.lng, name));
          }
        } catch {
          // Keep the coordinate-based name on network failure
        }
      });
    })();

    return () => {
      mounted = false;
      mapRef.current?.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, []);

  return (
    <div ref={containerRef} className="h-64 w-full border-2 border-black" />
  );
}

export function LocationPickerField({ label }: { label?: string }) {
  const field = useFieldContext<LocationValue>();
  const venueNameId = useId();
  const latitudeId = useId();
  const longitudeId = useId();

  return (
    <div className="mb-4">
      <label className="block font-bold mb-1">{label ?? "Location"}</label>
      <ClientOnly
        fallback={
          <div className="h-64 w-full border-2 border-black bg-gray-100" />
        }
      >
        <LocationMap
          value={field.state.value}
          onChange={(v) => field.handleChange(v)}
        />
      </ClientOnly>
      {field.state.value && (
        <div className="mt-2 space-y-2">
          <div>
            <label
              htmlFor={venueNameId}
              className="block text-xs text-gray-500 mb-0.5"
            >
              Venue name
            </label>
            <input
              id={venueNameId}
              type="text"
              className="w-full border-2 border-black px-2 py-1 text-sm"
              value={field.state.value.properties.name}
              onChange={(e) => {
                field.handleChange({
                  ...field.state.value!,
                  properties: { name: e.target.value },
                });
              }}
              placeholder="Venue name"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label
                htmlFor={latitudeId}
                className="block text-xs text-gray-500 mb-0.5"
              >
                Latitude
              </label>
              <input
                id={latitudeId}
                type="number"
                step="any"
                className="w-full border-2 border-black px-2 py-1 text-sm"
                value={field.state.value.geometry.coordinates[1]}
                onChange={(e) => {
                  const lat = parseFloat(e.target.value);
                  if (isNaN(lat)) return;
                  field.handleChange({
                    ...field.state.value!,
                    geometry: {
                      ...field.state.value!.geometry,
                      coordinates: [
                        field.state.value!.geometry.coordinates[0],
                        lat,
                      ],
                    },
                  });
                }}
              />
            </div>
            <div>
              <label
                htmlFor={longitudeId}
                className="block text-xs text-gray-500 mb-0.5"
              >
                Longitude
              </label>
              <input
                id={longitudeId}
                type="number"
                step="any"
                className="w-full border-2 border-black px-2 py-1 text-sm"
                value={field.state.value.geometry.coordinates[0]}
                onChange={(e) => {
                  const lng = parseFloat(e.target.value);
                  if (isNaN(lng)) return;
                  field.handleChange({
                    ...field.state.value!,
                    geometry: {
                      ...field.state.value!.geometry,
                      coordinates: [
                        lng,
                        field.state.value!.geometry.coordinates[1],
                      ],
                    },
                  });
                }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
