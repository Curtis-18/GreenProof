"use client";

import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";
import type { MapPoint } from "@/lib/types";
import { ACTION_COLORS } from "./action-colors";

const KAMPALA: L.LatLngTuple = [0.3476, 32.5825];

const popup = (p: MapPoint) => {
  const el = document.createElement("div");
  for (const line of [p.actionId, p.actionType, p.groupName]) {
    const row = document.createElement("div");
    row.textContent = line;
    el.append(row);
  }
  return el;
};

export default function DashboardMap({ points }: { points: MapPoint[] }) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const markers = useRef<L.LayerGroup | null>(null);
  const fitted = useRef(0);

  useEffect(() => {
    if (!container.current) return;
    const created = L.map(container.current, { scrollWheelZoom: false }).setView(KAMPALA, 12);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(created);
    map.current = created;
    markers.current = L.layerGroup().addTo(created);
    return () => {
      created.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    if (!map.current || !markers.current) return;
    markers.current.clearLayers();
    for (const p of points)
      L.circleMarker([p.latitude, p.longitude], {
        radius: 8,
        color: "#ffffff",
        weight: 2,
        fillColor: ACTION_COLORS[p.actionType] ?? "#52525b",
        fillOpacity: 0.9,
      })
        .bindPopup(popup(p))
        .addTo(markers.current);
    // Refit only when points are added, so a viewer's own panning is kept between polls.
    if (points.length > fitted.current) {
      map.current.fitBounds(L.latLngBounds(points.map((p) => [p.latitude, p.longitude])), {
        padding: [40, 40],
        maxZoom: 15,
      });
    }
    fitted.current = points.length;
  }, [points]);

  return <div ref={container} className="h-full w-full" />;
}
