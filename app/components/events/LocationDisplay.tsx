import "leaflet/dist/leaflet.css";
import type L from "leaflet";
import { useEffect, useRef } from "react";
import type { LocationValue } from "~/lib/events/location";
import ClientOnly from "~/components/ClientOnly";
import { addOsmTileLayer, fixLeafletIconUrls } from "~/lib/leaflet-setup";

function LocationMapDisplay({ value }: { value: NonNullable<LocationValue> }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const valueRef = useRef(value);
  useEffect(() => {
    valueRef.current = value;
  });

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    let mounted = true;

    (async () => {
      const L = (await import("leaflet")).default;
      if (!mounted || !containerRef.current) return;

      fixLeafletIconUrls(L);

      const [lng, lat] = valueRef.current.geometry.coordinates;
      const map = L.map(containerRef.current, {
        zoomControl: false,
        dragging: false,
        scrollWheelZoom: false,
        doubleClickZoom: false,
        touchZoom: false,
        boxZoom: false,
        keyboard: false,
      }).setView([lat, lng], 15);
      mapRef.current = map;

      addOsmTileLayer(L, map);

      const googleMapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
      L.marker([lat, lng])
        .bindPopup(
          `<a href="${googleMapsUrl}" target="_blank" rel="noopener noreferrer">Get directions</a>`,
        )
        .addTo(map);
    })();

    return () => {
      mounted = false;
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, []);

  return <div ref={containerRef} className="h-40 w-full" />;
}

export function LocationDisplay({ location }: { location: LocationValue }) {
  if (!location) return null;

  return (
    <div className="border border-black overflow-hidden isolate">
      <ClientOnly fallback={<div className="h-40 w-full bg-gray-100" />}>
        <LocationMapDisplay
          key={String(location.geometry.coordinates)}
          value={location}
        />
      </ClientOnly>
      <p className="text-sm px-2 py-1 bg-white">{location.properties.name}</p>
    </div>
  );
}
