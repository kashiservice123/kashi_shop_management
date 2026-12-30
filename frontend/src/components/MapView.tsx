"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";

export type Pin = { lat: number; lng: number; label: string; kind: "shop" | "driver" | "drop" };
const COLORS = { shop: "#0f565b", driver: "#c23a22", drop: "#f4b133" };

export default function MapView({ pins, radiusKm, onPick }: { pins: Pin[]; radiusKm?: number; onPick?: (lat: number, lng: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const state = useRef<{ L: any; map: any; layer: any; fitted: boolean } | null>(null);
  const latest = useRef({ pins, radiusKm, onPick });
  latest.current = { pins, radiusKm, onPick };

  function draw() {
    const s = state.current;
    if (!s) return;
    const { pins, radiusKm } = latest.current;
    s.layer.clearLayers();
    for (const p of pins) {
      // text content, never HTML: labels contain user-typed names
      const el = document.createElement("span");
      el.textContent = p.label;
      s.L.circleMarker([p.lat, p.lng], { radius: p.kind === "shop" ? 10 : 8, color: "#fff", weight: 2, fillColor: COLORS[p.kind], fillOpacity: 1 }).bindTooltip(el).addTo(s.layer);
      if (p.kind === "shop" && radiusKm) s.L.circle([p.lat, p.lng], { radius: radiusKm * 1000, color: COLORS.shop, weight: 1, fillOpacity: 0.06 }).addTo(s.layer);
    }
    if (!s.fitted && pins.length) {
      s.map.fitBounds(s.L.latLngBounds(pins.map((p) => [p.lat, p.lng])).pad(0.4), { maxZoom: 14 });
      s.fitted = true;
    }
  }

  useEffect(() => {
    let dead = false;
    void import("leaflet").then((mod) => {
      const L = (mod as any).default ?? mod;
      if (dead || !box.current) return;
      const map = L.map(box.current).setView([25.3176, 82.9739], 12);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "&copy; OpenStreetMap", maxZoom: 19 }).addTo(map);
      map.on("click", (e: any) => latest.current.onPick?.(+e.latlng.lat.toFixed(6), +e.latlng.lng.toFixed(6)));
      state.current = { L, map, layer: L.layerGroup().addTo(map), fitted: false };
      draw();
    });
    return () => {
      dead = true;
      state.current?.map.remove();
      state.current = null;
    };
  }, []);
  useEffect(draw, [pins, radiusKm]);

  return <div ref={box} className="map" />;
}
