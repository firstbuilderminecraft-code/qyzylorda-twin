"use client";

import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import type { ExpressionSpecification, GeoJSONSource, MapMouseEvent, StyleSpecification } from "maplibre-gl";
import type { FeatureCollection } from "geojson";
import "maplibre-gl/dist/maplibre-gl.css";
import type { Street } from "@/lib/streetSearch";
import { CITY, DISTRICTS, MAP_VIEW } from "@/data/kyzylordaData";
import { INFRA_BY_TYPE, type InfraType, type PlacedObject } from "@/data/infrastructure";
import { layerValue, stressColor, type LayerId, type SimResult } from "@/lib/simulationEngine";
import { t, type Lang } from "@/lib/i18n";

export interface MapToggles {
  buildings: boolean;
  districts: boolean;
  columns: boolean;
  infra: boolean;
  roads: boolean;
  construction: boolean;
}

interface Props {
  lang: Lang;
  layer: LayerId;
  sim: SimResult;
  selected: string | null;
  onSelect: (id: string | null) => void;
  placing: InfraType | null;
  draftStart: [number, number] | null;
  onMapClick: (lngLat: [number, number]) => void;
  objects: PlacedObject[];
  toggles: MapToggles;
  street: Street | null;
  /** Called with every GPS fix, also when the fix is outside the map bounds. */
  onLocate?: (pt: [number, number], accuracyM: number) => void;
  onLocateError?: (code: number) => void;
}

const STYLE: StyleSpecification = {
  version: 8,
  // OpenFreeMap: free OpenStreetMap vector tiles, no API key, no usage limits.
  // (CARTO raster basemaps now watermark tiles with "API KEY REQUIRED".)
  glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
  sources: {
    ofm: {
      type: "vector",
      url: "https://tiles.openfreemap.org/planet",
      attribution: '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> © <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a> contributors',
    },
  },
  layers: [
    { id: "bg", type: "background", paint: { "background-color": "#14213D" } },
    { id: "landcover", type: "fill", source: "ofm", "source-layer": "landcover", paint: { "fill-color": "#0B1A17", "fill-opacity": 0.7 } },
    { id: "landuse", type: "fill", source: "ofm", "source-layer": "landuse", paint: { "fill-color": ["match", ["get", "class"], "residential", "#0C1322", "industrial", "#141325", "commercial", "#121729", "#0B1220"], "fill-opacity": 0.8 } },
    { id: "park", type: "fill", source: "ofm", "source-layer": "park", paint: { "fill-color": "#0D2420", "fill-opacity": 0.8 } },
    { id: "water-base", type: "fill", source: "ofm", "source-layer": "water", paint: { "fill-color": "#08283A" } },
    { id: "waterway-base", type: "line", source: "ofm", "source-layer": "waterway", paint: { "line-color": "#0B3A50", "line-width": 1 } },
    { id: "aeroway", type: "fill", source: "ofm", "source-layer": "aeroway", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": "#111827" } },
    {
      id: "streets", type: "line", source: "ofm", "source-layer": "transportation",
      filter: ["match", ["get", "class"], ["minor", "service", "track", "path"], true, false],
      paint: { "line-color": "#1B2436", "line-width": ["interpolate", ["linear"], ["zoom"], 12, 0.4, 16, 3] },
    },
    {
      id: "major-roads", type: "line", source: "ofm", "source-layer": "transportation",
      filter: ["match", ["get", "class"], ["motorway", "trunk", "primary", "secondary", "tertiary"], true, false],
      paint: { "line-color": "#26324A", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.8, 16, 6] },
    },
    { id: "rail", type: "line", source: "ofm", "source-layer": "transportation", filter: ["==", ["get", "class"], "rail"], paint: { "line-color": "#334155", "line-width": 1.2, "line-dasharray": [3, 2] } },
    {
      id: "street-names", type: "symbol", source: "ofm", "source-layer": "transportation_name", minzoom: 14.5,
      layout: { "symbol-placement": "line", "text-field": ["coalesce", ["get", "name:kk"], ["get", "name"]], "text-font": ["Noto Sans Regular"], "text-size": 10 },
      paint: { "text-color": "#64748B", "text-halo-color": "#14213D", "text-halo-width": 1.2 },
    },
  ],
};

const INFRA_COLORS: Record<string, string> = {
  power_plant: "#F97316", substation: "#E879F9", water_works: "#06B6D4", water_tower: "#22D3EE", wastewater: "#14B8A6",
  hospital: "#F43F5E", school: "#38BDF8", kindergarten: "#7DD3FC", university: "#818CF8", mall: "#FB923C", supermarket: "#FDBA74",
  rail_station: "#E2E8F0", airport: "#E2E8F0", bus_station: "#CBD5E1", fire_station: "#EF4444", police: "#60A5FA", stadium: "#A3E635", park: "#4ADE80",
};

const LAYER_INFRA: Record<LayerId, string[]> = {
  stress: ["power_plant", "substation", "water_works", "water_tower", "wastewater", "hospital", "university", "mall", "rail_station", "airport", "stadium", "school", "kindergarten", "fire_station"],
  transport: ["rail_station", "airport", "bus_station", "mall", "university", "stadium", "school"],
  water: ["water_works", "water_tower", "wastewater", "hospital"],
  energy: ["power_plant", "substation", "hospital", "mall", "university"],
};

function colorExpr(values: number[], key: "d" | "id"): ExpressionSpecification {
  const expr: unknown[] = ["match", ["get", key]];
  values.forEach((v, i) => expr.push(key === "d" ? i : DISTRICTS[i].id, stressColor(v)));
  expr.push("#334155");
  return expr as ExpressionSpecification;
}
function heightExpr(values: number[]): ExpressionSpecification {
  const expr: unknown[] = ["match", ["get", "id"]];
  values.forEach((v, i) => expr.push(DISTRICTS[i].id, Math.max(20, v * 9)));
  expr.push(0);
  return expr as ExpressionSpecification;
}

function objectsGeoJSON(objects: PlacedObject[]): FeatureCollection {
  return {
    type: "FeatureCollection",
    features: objects.map((o) => ({
      type: "Feature",
      properties: { id: o.id, color: INFRA_BY_TYPE[o.type].color, type: o.type, planned: o.planned ? 1 : 0 },
      geometry: o.coords.length > 1 ? { type: "LineString", coordinates: o.coords } : { type: "Point", coordinates: o.coords[0] },
    })),
  };
}

function bridgesGeoJSON(sim: SimResult): FeatureCollection {
  return {
    type: "FeatureCollection",
    features: sim.bridges
      .filter((b) => !b.planned && CITY.bridges.some((cb) => cb.id === b.id))
      .map((b) => ({
        type: "Feature",
        properties: { id: b.id, color: b.closed ? "#64748B" : stressColor(b.load), closed: b.closed ? 1 : 0, load: Math.round(b.load) },
        geometry: { type: "LineString", coordinates: b.coords },
      })),
  };
}

// ---------- geolocation ----------
const LOCATE_SVG =
  '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="2" x2="5" y1="12" y2="12"/><line x1="19" x2="22" y1="12" y2="12"/><line x1="12" x2="12" y1="2" y2="5"/><line x1="12" x2="12" y1="19" y2="22"/><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="3"/></svg>';

type LocateState = "off" | "wait" | "on" | "error";

class LocateControl implements maplibregl.IControl {
  private container: HTMLDivElement | null = null;
  private btn: HTMLButtonElement | null = null;
  constructor(private onClick: () => void) {}
  onAdd() {
    this.container = document.createElement("div");
    this.container.className = "maplibregl-ctrl maplibregl-ctrl-group";
    this.btn = document.createElement("button");
    this.btn.type = "button";
    this.btn.className = "twin-locate";
    this.btn.dataset.state = "off";
    this.btn.innerHTML = LOCATE_SVG;
    this.btn.addEventListener("click", this.onClick);
    this.container.appendChild(this.btn);
    return this.container;
  }
  onRemove() {
    this.container?.remove();
  }
  setState(s: LocateState) {
    if (this.btn) this.btn.dataset.state = s;
  }
  setLabel(label: string) {
    if (!this.btn) return;
    this.btn.title = label;
    this.btn.setAttribute("aria-label", label);
  }
}

/** Accuracy circle as a polygon (metres → degrees at the point's latitude). */
function circlePolygon(c: [number, number], radiusM: number): FeatureCollection {
  const ring: [number, number][] = [];
  const kx = 111320 * Math.cos((c[1] * Math.PI) / 180), ky = 110540;
  for (let i = 0; i <= 48; i++) {
    const a = (i / 48) * 2 * Math.PI;
    ring.push([c[0] + (Math.cos(a) * radiusM) / kx, c[1] + (Math.sin(a) * radiusM) / ky]);
  }
  return { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring] } }] };
}

export default function CityMap(props: Props) {
  const { lang, layer, sim, selected, placing, draftStart, objects, toggles, street } = props;
  const streetPopup = useRef<maplibregl.Popup | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [ready, setReady] = useState(false);
  const cb = useRef(props);
  useEffect(() => {
    cb.current = props;
  });
  const markers = useRef<maplibregl.Marker[]>([]);
  const prevValues = useRef<number[] | null>(null);
  const anim = useRef<number | null>(null);

  // ---------- geolocation ----------
  const locateCtl = useRef<LocateControl | null>(null);
  const watchId = useRef<number | null>(null);
  const meMarker = useRef<maplibregl.Marker | null>(null);
  const toggleLocate = useRef<() => void>(() => {});
  useEffect(() => {
    toggleLocate.current = () => {
      const map = mapRef.current;
      const ctl = locateCtl.current;
      if (!map || !ctl) return;
      const stop = () => {
        if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
        watchId.current = null;
      };
      if (watchId.current !== null) {
        // second click: stop following and remove the dot
        stop();
        meMarker.current?.remove();
        meMarker.current = null;
        (map.getSource("me-acc") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: [] });
        ctl.setState("off");
        return;
      }
      if (!("geolocation" in navigator)) {
        ctl.setState("error");
        cb.current.onLocateError?.(2);
        return;
      }
      ctl.setState("wait");
      let first = true;
      watchId.current = navigator.geolocation.watchPosition(
        (pos) => {
          const pt: [number, number] = [pos.coords.longitude, pos.coords.latitude];
          const acc = pos.coords.accuracy;
          ctl.setState("on");
          const b = map.getMaxBounds();
          const inside = !b || b.contains(pt);
          if (inside) {
            if (!meMarker.current) {
              const el = document.createElement("div");
              el.className = "me-dot";
              meMarker.current = new maplibregl.Marker({ element: el }).setLngLat(pt).addTo(map);
            } else meMarker.current.setLngLat(pt);
            (map.getSource("me-acc") as GeoJSONSource | undefined)?.setData(circlePolygon(pt, Math.min(acc, 3000)));
            if (first) map.flyTo({ center: pt, zoom: Math.max(map.getZoom(), 15.5), duration: 1600 });
          }
          first = false;
          cb.current.onLocate?.(pt, acc);
        },
        (err) => {
          stop();
          ctl.setState("error");
          cb.current.onLocateError?.(err.code);
        },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 },
      );
    };
  });
  useEffect(() => () => {
    if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
  }, []);
  useEffect(() => {
    locateCtl.current?.setLabel(t("myLocation", lang));
  }, [lang, ready]);

  // ---------- init ----------
  useEffect(() => {
    if (!container.current || mapRef.current) return;
    // MapLibre v6 ships its worker as a separate ES module; serve it from /public (copied on
    // postinstall) so it loads the same way under Turbopack, webpack and Vercel.
    maplibregl.setWorkerUrl("/maplibre-gl-worker.mjs");
    const map = new maplibregl.Map({
      container: container.current,
      style: STYLE,
      center: MAP_VIEW.center,
      zoom: MAP_VIEW.zoom,
      pitch: MAP_VIEW.pitch,
      bearing: MAP_VIEW.bearing,
      maxPitch: 70,
      attributionControl: { compact: true },
      // keep the whole Kyzylorda city akimat area reachable
      maxBounds: [[65.1, 44.6], [65.9, 45.05]],
    });
    mapRef.current = map;
    // own geolocation control: MapLibre's GeolocateControl silently greys out when permission is
    // denied, this one always reacts and reports the reason to the UI
    const locate = new LocateControl(() => toggleLocate.current());
    locateCtl.current = locate;
    map.addControl(locate, "bottom-right");
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "bottom-right");

    map.on("load", () => {
      const add = (id: string, data: string | FeatureCollection) => map.addSource(id, { type: "geojson", data });
      add("water", "/data/water.geojson");
      add("roads", "/data/roads.geojson");
      add("districts", "/data/districts.geojson");
      add("buildings", "/data/buildings.geojson");
      add("construction", "/data/construction.geojson");
      add("infra", "/data/infra.geojson");
      add("powerlines", "/data/powerlines.geojson");
      add("bridges", { type: "FeatureCollection", features: [] });
      add("objects", { type: "FeatureCollection", features: [] });
      add("draft", { type: "FeatureCollection", features: [] });
      add("street-hl", { type: "FeatureCollection", features: [] });
      add("me-acc", { type: "FeatureCollection", features: [] });

      map.addLayer({ id: "water-fill", type: "fill", source: "water", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": "#0E7490", "fill-opacity": 0.35 } });
      map.addLayer({ id: "river-glow", type: "line", source: "water", filter: ["all", ["==", ["geometry-type"], "LineString"], ["==", ["get", "main"], 1]], paint: { "line-color": "#06B6D4", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 8, 15, 26], "line-blur": 10, "line-opacity": 0.45 } });
      map.addLayer({ id: "river-line", type: "line", source: "water", filter: ["==", ["geometry-type"], "LineString"], paint: { "line-color": ["case", ["==", ["get", "main"], 1], "#22D3EE", "#0891B2"], "line-width": ["case", ["==", ["get", "main"], 1], 2.6, 1], "line-opacity": 0.9 } });
      map.addLayer({ id: "district-fill", type: "fill", source: "districts", paint: { "fill-color": "#10B981", "fill-opacity": 0.13 } });
      map.addLayer({ id: "roads-line", type: "line", source: "roads", paint: { "line-color": "#475569", "line-width": ["interpolate", ["linear"], ["zoom"], 11, ["*", 0.3, ["get", "l"]], 16, ["*", 1.6, ["get", "l"]]], "line-opacity": 0.8 } });
      map.addLayer({ id: "powerlines", type: "line", source: "powerlines", layout: { visibility: "none" }, paint: { "line-color": "#E879F9", "line-width": 1.2, "line-dasharray": [2, 2], "line-opacity": 0.8 } });
      map.addLayer({ id: "construction-fill", type: "fill", source: "construction", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": "#A855F7", "fill-opacity": 0.22 } });
      map.addLayer({ id: "construction-line", type: "line", source: "construction", paint: { "line-color": "#C084FC", "line-width": 1.4, "line-dasharray": [2, 1.5] } });
      map.addLayer({ id: "district-columns", type: "fill-extrusion", source: "districts", layout: { visibility: "none" }, paint: { "fill-extrusion-color": "#10B981", "fill-extrusion-height": 0, "fill-extrusion-opacity": 0.35, "fill-extrusion-height-transition": { duration: 600, delay: 0 } } });
      map.addLayer({
        id: "buildings-3d", type: "fill-extrusion", source: "buildings",
        paint: {
          "fill-extrusion-color": "#10B981",
          "fill-extrusion-height": ["interpolate", ["linear"], ["zoom"], 11, ["*", ["get", "h"], 0.6], 14, ["get", "h"]],
          "fill-extrusion-base": 0,
          "fill-extrusion-opacity": 0.88,
          "fill-extrusion-vertical-gradient": true,
        },
      });
      map.addLayer({ id: "district-line", type: "line", source: "districts", paint: { "line-color": "#67E8F9", "line-width": 1, "line-opacity": 0.35, "line-dasharray": [3, 2] } });
      map.addLayer({ id: "district-selected", type: "line", source: "districts", filter: ["==", ["get", "id"], ""], paint: { "line-color": "#F8FAFC", "line-width": 3, "line-opacity": 0.95 } });
      map.addLayer({ id: "bridges-glow", type: "line", source: "bridges", paint: { "line-color": ["get", "color"], "line-width": 16, "line-blur": 8, "line-opacity": 0.55 } });
      map.addLayer({ id: "bridges-line", type: "line", source: "bridges", paint: { "line-color": ["get", "color"], "line-width": 5 } });
      map.addLayer({ id: "objects-line-glow", type: "line", source: "objects", filter: ["==", ["geometry-type"], "LineString"], paint: { "line-color": ["get", "color"], "line-width": 16, "line-blur": 8, "line-opacity": 0.6 } });
      map.addLayer({ id: "objects-line", type: "line", source: "objects", filter: ["==", ["geometry-type"], "LineString"], paint: { "line-color": ["get", "color"], "line-width": 5, "line-dasharray": ["case", ["==", ["get", "planned"], 1], ["literal", [1.5, 1]], ["literal", [1, 0]]] } });
      map.addLayer({ id: "infra-pts", type: "circle", source: "infra", minzoom: 11.5, paint: { "circle-color": ["coalesce", ["get", ["get", "t"], ["literal", INFRA_COLORS]], "#94A3B8"], "circle-radius": ["interpolate", ["linear"], ["zoom"], 11.5, 2.5, 15, 6], "circle-stroke-color": "#14213D", "circle-stroke-width": 1.2 } });
      map.addLayer({ id: "objects-glow", type: "circle", source: "objects", filter: ["==", ["geometry-type"], "Point"], paint: { "circle-color": ["get", "color"], "circle-radius": 22, "circle-blur": 1, "circle-opacity": 0.6 } });
      map.addLayer({ id: "objects-pt", type: "circle", source: "objects", filter: ["==", ["geometry-type"], "Point"], paint: { "circle-color": ["get", "color"], "circle-radius": 8, "circle-stroke-color": "#F8FAFC", "circle-stroke-width": 2 } });
      map.addLayer({ id: "me-acc-fill", type: "fill", source: "me-acc", paint: { "fill-color": "#22D3EE", "fill-opacity": 0.12 } });
      map.addLayer({ id: "me-acc-line", type: "line", source: "me-acc", paint: { "line-color": "#22D3EE", "line-width": 1, "line-opacity": 0.6 } });
      // street search highlight (drawn above buildings)
      map.addLayer({ id: "street-glow", type: "line", source: "street-hl", filter: ["==", ["geometry-type"], "LineString"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#FDE047", "line-width": 18, "line-blur": 10, "line-opacity": 0.55 } });
      map.addLayer({ id: "street-line", type: "line", source: "street-hl", filter: ["==", ["geometry-type"], "LineString"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#FEF08A", "line-width": 4 } });
      map.addLayer({ id: "street-houses", type: "circle", source: "street-hl", filter: ["==", ["geometry-type"], "Point"], paint: { "circle-color": "#FDE047", "circle-radius": 4.5, "circle-stroke-color": "#14213D", "circle-stroke-width": 1, "circle-opacity": 0.95 } });
      map.addLayer({ id: "draft-pt", type: "circle", source: "draft", paint: { "circle-color": "#F8FAFC", "circle-radius": 6, "circle-stroke-color": "#06B6D4", "circle-stroke-width": 3 } });

      // district labels as HTML markers (no glyph server dependency)
      markers.current = DISTRICTS.map((d) => {
        const el = document.createElement("div");
        el.className = "district-label";
        el.dataset.id = d.id;
        el.textContent = d.name.kk;
        el.addEventListener("click", (e) => {
          e.stopPropagation();
          if (cb.current.placing) return;
          cb.current.onSelect(d.id);
        });
        return new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat(d.center).addTo(map);
      });

      setReady(true);
    });

    const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: true, className: "twin-popup", offset: 10 });
    map.on("click", (e: MapMouseEvent) => {
      const { placing: pl, onMapClick, onSelect, lang: lg } = cb.current;
      if (pl) {
        onMapClick([e.lngLat.lng, e.lngLat.lat]);
        return;
      }
      const infra = map.queryRenderedFeatures(e.point, { layers: ["infra-pts"] })[0];
      if (infra) {
        const p = infra.properties as Record<string, string | null>;
        const name = (lg === "ru" ? p.nr : lg === "en" ? p.ne : p.n) ?? p.n ?? p.nr ?? "—";
        popup.setLngLat(e.lngLat).setHTML(`<b>${escapeHtml(name)}</b><br/><span>${escapeHtml(p.t ?? "")}${p.v ? ` · ${escapeHtml(String(p.v))} V` : ""}</span><br/><small>OSM</small>`).addTo(map);
        return;
      }
      const b = map.queryRenderedFeatures(e.point, { layers: ["bridges-line"] })[0];
      if (b) {
        popup.setLngLat(e.lngLat).setHTML(`<b>${t("bridgeLoad", lg)}</b>: ${b.properties?.load}%`).addTo(map);
        return;
      }
      const f = map.queryRenderedFeatures(e.point, { layers: ["buildings-3d", "district-fill"] })[0];
      if (f) {
        const id = f.layer.id === "buildings-3d" ? DISTRICTS[f.properties?.d as number]?.id : (f.properties?.id as string);
        onSelect(id ?? null);
      } else onSelect(null);
    });
    map.on("mousemove", (e: MapMouseEvent) => {
      const pl = cb.current.placing;
      const hit = map.queryRenderedFeatures(e.point, { layers: ["infra-pts", "bridges-line"] }).length > 0;
      map.getCanvas().style.cursor = pl ? "crosshair" : hit ? "pointer" : "";
    });

    return () => {
      markers.current.forEach((m) => m.remove());
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // ---------- data-driven colours (tweened) ----------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const target = DISTRICTS.map((d) => layerValue(sim.districts[d.id], layer));
    const from = prevValues.current ?? target;
    if (anim.current) cancelAnimationFrame(anim.current);
    const start = performance.now();
    const DURATION = 550;
    let lastPaint = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / DURATION);
      const e = 1 - Math.pow(1 - k, 3);
      if (now - lastPaint > 70 || k === 1) {
        lastPaint = now;
        const v = target.map((x, i) => from[i] + (x - from[i]) * e);
        prevValues.current = v;
        map.setPaintProperty("buildings-3d", "fill-extrusion-color", colorExpr(v, "d"));
        map.setPaintProperty("district-fill", "fill-color", colorExpr(v, "id"));
        map.setPaintProperty("district-columns", "fill-extrusion-color", colorExpr(v, "id"));
        map.setPaintProperty("district-columns", "fill-extrusion-height", heightExpr(v));
        if (layer === "transport") map.setPaintProperty("roads-line", "line-color", colorExpr(v, "d"));
      }
      if (k < 1) anim.current = requestAnimationFrame(step);
    };
    anim.current = requestAnimationFrame(step);
    if (layer !== "transport") map.setPaintProperty("roads-line", "line-color", "#475569");
    (map.getSource("bridges") as GeoJSONSource | undefined)?.setData(bridgesGeoJSON(sim));
    // label colouring
    markers.current.forEach((m) => {
      const el = m.getElement();
      const id = el.dataset.id!;
      const v = layerValue(sim.districts[id], layer);
      el.style.setProperty("--c", stressColor(v));
    });
  }, [sim, layer, ready]);

  // ---------- labels language ----------
  useEffect(() => {
    markers.current.forEach((m) => {
      const el = m.getElement();
      const d = DISTRICTS.find((x) => x.id === el.dataset.id);
      if (d) el.textContent = d.name[lang];
    });
  }, [lang, ready]);

  // ---------- selection ----------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    map.setFilter("district-selected", ["==", ["get", "id"], selected ?? ""]);
    const idx = selected ? DISTRICTS.findIndex((d) => d.id === selected) : -1;
    map.setPaintProperty("buildings-3d", "fill-extrusion-opacity", 0.88);
    map.setPaintProperty("district-fill", "fill-opacity", idx >= 0 ? ["case", ["==", ["get", "id"], selected], 0.32, 0.08] : 0.13);
    markers.current.forEach((m) => m.getElement().classList.toggle("active", m.getElement().dataset.id === selected));
  }, [selected, ready]);

  // ---------- infra filter per layer + powerlines ----------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    map.setFilter("infra-pts", ["in", ["get", "t"], ["literal", LAYER_INFRA[layer]]]);
    map.setLayoutProperty("powerlines", "visibility", layer === "energy" ? "visible" : "none");
  }, [layer, ready]);

  // ---------- toggles ----------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const vis = (id: string, on: boolean) => map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
    vis("buildings-3d", toggles.buildings);
    vis("district-fill", toggles.districts);
    vis("district-line", toggles.districts);
    vis("district-columns", toggles.columns);
    vis("infra-pts", toggles.infra);
    vis("roads-line", toggles.roads);
    vis("construction-fill", toggles.construction);
    vis("construction-line", toggles.construction);
    markers.current.forEach((m) => (m.getElement().style.display = toggles.districts ? "" : "none"));
  }, [toggles, ready]);

  // ---------- street search highlight ----------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    streetPopup.current?.remove();
    const src = map.getSource("street-hl") as GeoJSONSource | undefined;
    if (!street) {
      src?.setData({ type: "FeatureCollection", features: [] });
      return;
    }
    src?.setData({
      type: "FeatureCollection",
      features: street.g
        ? street.g.map((line) => ({ type: "Feature" as const, properties: {}, geometry: { type: "LineString" as const, coordinates: line } }))
        : (street.p ?? []).map((pt) => ({ type: "Feature" as const, properties: {}, geometry: { type: "Point" as const, coordinates: pt } })),
    });
    const [x0, y0, x1, y1] = street.b;
    const pad = 0.0015;
    map.fitBounds([[x0 - pad, y0 - pad], [x1 + pad, y1 + pad]], { padding: { top: 150, bottom: 60, left: 40, right: 40 }, maxZoom: 16.5, pitch: 50, duration: 1400 });
    const label = (lang === "ru" ? street.ru : lang === "en" ? street.en : street.kk) ?? street.n;
    streetPopup.current = new maplibregl.Popup({ closeButton: false, closeOnClick: false, className: "twin-popup", offset: 12 })
      .setLngLat(street.c)
      .setHTML(`<b>${escapeHtml(label)}</b>`)
      .addTo(map);
  }, [street, lang, ready]);

  // ---------- placed objects + draft ----------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    (map.getSource("objects") as GeoJSONSource | undefined)?.setData(objectsGeoJSON(objects));
    (map.getSource("draft") as GeoJSONSource | undefined)?.setData({
      type: "FeatureCollection",
      features: draftStart ? [{ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: draftStart } }] : [],
    });
  }, [objects, draftStart, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (map) map.getCanvas().style.cursor = placing ? "crosshair" : "";
  }, [placing]);

  return (
    <div className="absolute inset-0">
      <div ref={container} style={{ position: "absolute", inset: 0 }} />
      {!ready && (
        <div className="absolute inset-0 grid place-items-center text-cyan-300/80 text-sm tracking-widest">
          <div className="flex items-center gap-3"><span className="h-2 w-2 rounded-full bg-cyan-400 animate-ping" />{t("loadingMap", lang)}</div>
        </div>
      )}
    </div>
  );
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
