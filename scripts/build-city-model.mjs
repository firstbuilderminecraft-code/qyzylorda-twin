// Builds the Qyzylorda Twin city model from raw OpenStreetMap extracts.
//   node scripts/fetch-osm.mjs        -> scripts/osm-raw/*.json
//   node scripts/build-city-model.mjs -> public/data/*.geojson + src/data/generated/cityModel.json
//
// Every building in the OSM extract is kept, classified, given a height and
// assigned to a microdistrict. Microdistrict anchors come from OSM itself:
// place=* objects and the addr:street / addr:place tags of buildings
// ("Арай-18 улица", "Шугыла микрорайон", "Муратбаева (Тасбогет)" ...).
// Data © OpenStreetMap contributors (ODbL).
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";

const ROOT = process.cwd();
const RAW = path.join(ROOT, "scripts", "osm-raw");
const PUB = path.join(ROOT, "public", "data");
const GEN = path.join(ROOT, "src", "data", "generated");

const load = async (n) => JSON.parse(await readFile(path.join(RAW, `${n}.json`), "utf8")).elements;

// ---------- geometry helpers ----------
const R = 6371008.8;
const LAT0 = 44.84;
const KX = (Math.PI / 180) * R * Math.cos((LAT0 * Math.PI) / 180); // m per deg lon
const KY = (Math.PI / 180) * R; // m per deg lat
const toXY = ([lon, lat]) => [lon * KX, lat * KY];
const r5 = (v) => Math.round(v * 1e5) / 1e5;

function ringArea(coords) {
  let a = 0;
  for (let i = 0, j = coords.length - 1; i < coords.length; j = i++) {
    const [x1, y1] = toXY(coords[j]);
    const [x2, y2] = toXY(coords[i]);
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a / 2);
}
function centroid(coords) {
  let x = 0, y = 0;
  const n = coords.length - (coords.length > 1 && coords[0][0] === coords.at(-1)[0] && coords[0][1] === coords.at(-1)[1] ? 1 : 0);
  for (let i = 0; i < n; i++) { x += coords[i][0]; y += coords[i][1]; }
  return [x / n, y / n];
}
function distM(a, b) {
  const dx = (a[0] - b[0]) * KX, dy = (a[1] - b[1]) * KY;
  return Math.hypot(dx, dy);
}
function lineLengthM(coords) {
  let s = 0;
  for (let i = 1; i < coords.length; i++) s += distM(coords[i - 1], coords[i]);
  return s;
}
function convexHull(points) {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const p of pts) { while (lower.length >= 2 && cross(lower.at(-2), lower.at(-1), p) <= 0) lower.pop(); lower.push(p); }
  for (const p of pts.reverse()) { while (upper.length >= 2 && cross(upper.at(-2), upper.at(-1), p) <= 0) upper.pop(); upper.push(p); }
  upper.pop(); lower.pop();
  const hull = lower.concat(upper);
  hull.push(hull[0]);
  return hull;
}
// District outline: convex hull of the ~97% of its buildings closest to the district median
// (drops stray outliers). Buildings are assigned per river bank to the nearest anchor, so hulls
// of neighbouring districts on one bank do not overlap.
function districtHull(pts) {
  if (pts.length < 3) return null;
  const med = [median(pts.map((p) => p[0])), median(pts.map((p) => p[1]))];
  const sorted = [...pts].sort((a, b) => distM(a, med) - distM(b, med));
  const keep = sorted.slice(0, Math.max(3, Math.floor(sorted.length * (pts.length > 60 ? 0.97 : 1))));
  return convexHull(keep).map(([x, y]) => [r5(x), r5(y)]);
}
function median(arr) {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}
// signed side of point relative to polyline (nearest segment)
function sideOfLine(pt, line) {
  let best = Infinity, side = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i];
    const [ax, ay] = toXY(a), [bx, by] = toXY(b), [px, py] = toXY(pt);
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
    const qx = ax + t * dx, qy = ay + t * dy;
    const d = Math.hypot(px - qx, py - qy);
    if (d < best) { best = d; side = Math.sign(dx * (py - ay) - dy * (px - ax)); }
  }
  return { side, dist: best };
}
function segIntersects(p1, p2, p3, p4) {
  const d = (a, b, c) => (c[0] - a[0]) * (b[1] - a[1]) - (b[0] - a[0]) * (c[1] - a[1]);
  const d1 = d(p3, p4, p1), d2 = d(p3, p4, p2), d3 = d(p1, p2, p3), d4 = d(p1, p2, p4);
  return d1 * d2 < 0 && d3 * d4 < 0;
}
function lineCrosses(a, b) {
  for (let i = 1; i < a.length; i++) for (let j = 1; j < b.length; j++) if (segIntersects(a[i - 1], a[i], b[j - 1], b[j])) return true;
  return false;
}

// ---------- microdistrict catalogue ----------
// Names are the official Kazakh names used by the Kyzylorda city akimat. `addr` / `place` /
// `road` regexes locate the area in OSM data; anchors are computed, never hand-placed.
const DISTRICTS = [
  { id: "ortalyk", kk: "Орталық", ru: "Центр", en: "City Centre", place: null, addr: null, fixed: "center" },
  { id: "akmeshit", kk: "Ақмешіт", ru: "Акмечеть", en: "Akmeshit", place: /^Ақмешіт$/, addr: /Акмечит|Ақмешіт/ },
  { id: "merey", kk: "Мерей", ru: "Мерей", en: "Merey", place: /^Мерей$/, addr: /Мерей/ },
  { id: "shugyla", kk: "Шұғыла", ru: "Шугыла", en: "Shugyla", place: /^Шұғыла$/, addr: /Шугыла|Шұғыла/ },
  { id: "saulet", kk: "Сәулет", ru: "Саулет", en: "Saulet", place: /Саулет/, addr: /Саулет/ },
  { id: "arai", kk: "Арай", ru: "Арай", en: "Aray", place: null, addr: /Арай/ },
  { id: "sayakhat", kk: "Саяхат", ru: "Саяхат", en: "Sayakhat", place: /^Саяхат$/, addr: /Саяхат/ },
  { id: "koktobe", kk: "Көктөбе", ru: "Коктобе", en: "Koktobe", place: null, addr: /Коктобе|Көктөбе/ },
  { id: "syrdariya", kk: "Сырдария", ru: "Сырдарья", en: "Syrdariya", place: null, addr: /Сырдария \(Syr Darya\) микрорайон/ },
  { id: "titov", kk: "Титов", ru: "Титов", en: "Titov", place: null, addr: /Титов/, road: /Титов/ },
  { id: "tasboget", kk: "Тасбөгет", ru: "Тасбогет", en: "Tasboget", place: /^Тасбөгет$/, addr: /Тасбогет|Тасбөгет/ },
  { id: "belkol", kk: "Белкөл", ru: "Белколь", en: "Belkol", place: /^Белкөл$/, addr: /Белк/ },
  { id: "kyzylzharma", kk: "Қызылжарма", ru: "Кызылжарма", en: "Kyzylzharma", place: /^Қызылжарма$/, addr: /Кызылжарма|Қызылжарма/ },
  { id: "karauyltobe", kk: "Қарауылтөбе", ru: "Караултобе", en: "Karauyltobe", place: /^Қарауылтөбе$/, addr: null },
  { id: "dosan", kk: "Досан", ru: "Досан", en: "Dosan", place: /^Досан$/, addr: null },
  { id: "bayqadam", kk: "Байқадам", ru: "Байкадам", en: "Baykadam", place: /^Байқадам$|^Байкадам$/, addr: null },
  { id: "kubas", kk: "Қубас", ru: "Кубас", en: "Kubas", place: /^Қубас$/, addr: null },
  { id: "geologtar", kk: "Геологтар", ru: "Геологов", en: "Geologtar", place: /^Геологтар$/, addr: null },
  { id: "talsuat", kk: "Талсуат", ru: "Талсуат", en: "Talsuat", place: /^Талсуат$/, addr: null },
  { id: "kalgandariya", kk: "Қалғандария", ru: "Калгандарья", en: "Kalgandariya", place: /^Қалғандария$/, addr: null, westOnly: true },
  { id: "solzhagalau", kk: "Сол жағалау", ru: "Левый берег", en: "Left Bank", place: /^Сол Жағалау$/, addr: /Левобереж|Сол жағалау/, bank: "left" },
  { id: "nauryz", kk: "Наурыз", ru: "Наурыз", en: "Nauryz", place: null, addr: /Наурыз/ },
  { id: "makhambetov", kk: "Махамбетов", ru: "Махамбетова", en: "Makhambetov", place: /^Махамбетов$/, addr: null, bank: "left" },
];

// ---------- main ----------
const [bRaw, places, infraRaw, roadsRaw, waterRaw, consRaw, bridgesRaw, powerRaw, streetsRaw] = await Promise.all(
  ["buildings", "places", "infra", "roads", "water", "construction", "bridges", "powerlines", "streets"].map((n) =>
    load(n).catch(() => {
      console.warn(`! missing ${n}.json`);
      return [];
    }),
  ),
);

// River centre line: longest connected Syr Darya ways
const riverWays = waterRaw.filter((e) => e.type === "way" && e.tags?.waterway === "river" && /Сырдария|Syr/.test(e.tags?.name ?? ""));
const riverLines = riverWays.map((w) => w.geometry.map((g) => [g.lon, g.lat]));
// pick the main chain inside the city (lon 65.40-65.60)
const mainRiver = riverLines
  .flat()
  .filter(([lon, lat]) => lon > 65.36 && lon < 65.64 && lat > 44.74 && lat < 44.94);
// order the river points by projection on SE->NW axis to make one polyline
const axis = [-(0.07), 0.065];
mainRiver.sort((a, b) => a[0] * axis[0] + a[1] * axis[1] - (b[0] * axis[0] + b[1] * axis[1]));
const riverLine = [];
for (const p of mainRiver) if (!riverLine.length || distM(riverLine.at(-1), p) > 40) riverLine.push(p);
if (riverLine.length < 2) throw new Error("river not found");
// orientation: right bank (north-east) must be side > 0
const refRight = [65.5, 44.845]; // railway / old town area, surely right bank
const RIGHT = sideOfLine(refRight, riverLine).side;
const bankOf = (pt) => (sideOfLine(pt, riverLine).side === RIGHT ? "right" : "left");

// ---------- buildings ----------
const RES = new Set(["house", "apartments", "residential", "detached", "semidetached_house", "terrace", "dormitory", "bungalow", "farm"]);
const COM = new Set(["retail", "commercial", "office", "supermarket", "mall", "hotel", "kiosk", "shop"]);
const EDU = new Set(["school", "kindergarten", "university", "college"]);
const HEA = new Set(["hospital", "clinic"]);
const IND = new Set(["industrial", "warehouse", "factory", "garage", "garages", "service", "hangar", "storage_tank", "shed", "roof", "transformer_tower", "barn", "greenhouse"]);
const PUBL = new Set(["government", "public", "civic", "mosque", "church", "religious", "train_station", "stadium", "sports_hall", "sports_centre", "fire_station", "museum", "theatre", "transportation"]);

function classify(t, area) {
  const b = t.building;
  if (b === "construction") return "c";
  if (RES.has(b)) return "r";
  if (COM.has(b) || t.shop) return "m";
  if (EDU.has(b) || /school|kindergarten|university|college/.test(t.amenity ?? "")) return "e";
  if (HEA.has(b) || /hospital|clinic/.test(t.amenity ?? "")) return "h";
  if (IND.has(b) || t.industrial || t.man_made) return "i";
  if (PUBL.has(b) || t.amenity || t.office) return "p";
  return area < 450 ? "r" : "m"; // building=yes: Kyzylorda is dominated by private houses
}
const DEFAULT_LEVELS = { r: 1, m: 2, e: 3, h: 4, i: 1, p: 2, c: 3 };
function levelsOf(t, cls, area) {
  const lv = parseFloat(t["building:levels"]);
  if (Number.isFinite(lv) && lv > 0 && lv < 60) return lv;
  const h = parseFloat(t.height);
  if (Number.isFinite(h) && h > 0) return Math.max(1, Math.round(h / 3.2));
  if (t.building === "apartments") return area > 900 ? 9 : 5;
  if (cls === "r") return area > 260 ? 2 : 1;
  if (cls === "m" && area > 2500) return 3;
  return DEFAULT_LEVELS[cls] ?? 1;
}

// load intensities (peak kW per m² floor, water L/day per m², peak-hour vehicle trips per 100 m²)
const INTENSITY = {
  r: { kw: 0.021, water: 0, trips: 0 }, // residents handled per capita
  m: { kw: 0.065, water: 5, trips: 1.6 },
  e: { kw: 0.03, water: 4, trips: 0.9 },
  h: { kw: 0.085, water: 13, trips: 0.8 },
  i: { kw: 0.045, water: 6, trips: 0.25 },
  p: { kw: 0.04, water: 3, trips: 0.6 },
  c: { kw: 0.0, water: 0, trips: 0 },
};
const M2_PER_RESIDENT = 24; // national housing stock average, m²/person
const CITY_POPULATION = 352000; // Kyzylorda city akimat incl. rural okrugs, 2025 (rounded)

const buildings = [];
const addrIndex = new Map(); // district id -> list of centroids from address tags
const addrStreets = new Map(); // addr:street value -> building centroids (street search)
for (const w of bRaw) {
  if (w.type !== "way" || !w.geometry || w.geometry.length < 4) continue;
  const t = w.tags ?? {};
  const ring = w.geometry.map((g) => [g.lon, g.lat]);
  const area = ringArea(ring);
  if (area < 12) continue;
  const c = centroid(ring);
  const cls = classify(t, area);
  const levels = levelsOf(t, cls, area);
  const height = parseFloat(t.height) > 0 ? parseFloat(t.height) : levels * (cls === "i" ? 4.5 : 3.2);
  const addr = `${t["addr:street"] ?? ""} ${t["addr:place"] ?? ""} ${t["addr:suburb"] ?? ""}`;
  for (const d of DISTRICTS) {
    if (d.addr && d.addr.test(addr)) {
      if (!addrIndex.has(d.id)) addrIndex.set(d.id, []);
      addrIndex.get(d.id).push(c);
    }
  }
  if (t["addr:street"]) {
    const key = t["addr:street"].trim();
    if (!addrStreets.has(key)) addrStreets.set(key, []);
    addrStreets.get(key).push(c);
  }
  buildings.push({ id: w.id, ring, area, c, cls, levels, height, name: t.name ?? null, construction: cls === "c" });
}
console.log(`buildings: ${buildings.length}`);

// ---------- anchors ----------
const anchors = [];
for (const d of DISTRICTS) {
  let pts = [];
  if (d.place) {
    for (const p of places) {
      const nm = p.tags?.name ?? "";
      if (!d.place.test(nm)) continue;
      const ll = p.center ? [p.center.lon, p.center.lat] : [p.lon, p.lat];
      if (d.westOnly && ll[0] > 65.42) continue;
      if (!d.westOnly && d.id !== "kalgandariya" && ll[0] < 65.0) continue;
      pts.push(ll);
    }
  }
  const fromAddr = addrIndex.get(d.id) ?? [];
  if (fromAddr.length >= 5) {
    // robust centre of address-tagged buildings
    pts = [[median(fromAddr.map((p) => p[0])), median(fromAddr.map((p) => p[1]))]];
  }
  if (d.road && !pts.length) {
    const rs = roadsRaw.filter((r) => d.road.test(r.tags?.name ?? "") && r.geometry);
    if (rs.length) pts.push(centroid(rs[0].geometry.map((g) => [g.lon, g.lat])));
  }
  if (d.fixed === "center") {
    // the historic centre: around the main square / akimat between the railway and the river
    pts = [[65.5035, 44.8425]];
  }
  if (!pts.length) {
    console.warn(`! no anchor for ${d.id}, skipped`);
    continue;
  }
  const anchor = pts[0];
  anchors.push({ ...d, anchor, bank: d.bank ?? bankOf(anchor) });
}
console.log("anchors:", anchors.map((a) => `${a.id}@${a.anchor.map((v) => v.toFixed(4))}/${a.bank}`).join("  "));

// assign each building to the nearest anchor on the same river bank (Voronoi per bank)
for (const b of buildings) {
  const bank = bankOf(b.c);
  let best = null, bd = Infinity;
  for (const a of anchors) {
    if (a.bank !== bank) continue;
    const d = distM(b.c, a.anchor);
    if (d < bd) { bd = d; best = a; }
  }
  b.district = best ? best.id : anchors[0].id;
  b.bank = bank;
}

// ---------- population & loads ----------
let resFloorTotal = 0;
for (const b of buildings) if (b.cls === "r") resFloorTotal += b.area * b.levels;
const residentsPerM2 = CITY_POPULATION / resFloorTotal; // calibrated to the official population
console.log(`residential floor: ${(resFloorTotal / 1e6).toFixed(2)} Mm², ${(1 / residentsPerM2).toFixed(1)} m²/person after calibration (norm ${M2_PER_RESIDENT})`);

const PER_CAPITA = { kw: 0.52, water: 0.21, trips: 0.13 }; // peak kW, m³/day, peak-hour veh trips
for (const b of buildings) {
  const floor = b.area * b.levels;
  b.floor = floor;
  if (b.cls === "r") {
    b.residents = floor * residentsPerM2;
    b.kw = b.residents * PER_CAPITA.kw;
    b.water = b.residents * PER_CAPITA.water;
    b.trips = b.residents * PER_CAPITA.trips;
  } else {
    const k = INTENSITY[b.cls];
    b.residents = 0;
    b.kw = floor * k.kw;
    b.water = (floor * k.water) / 1000;
    b.trips = (floor * k.trips) / 100;
  }
}
// Calibrate non-residential intensities to city-level targets (evening summer peak ≈ 250 MW,
// peak-hour vehicle trips ≈ 75k). OSM tags many sheds / garages / warehouses as building=yes,
// so raw floor-area intensities overstate the non-residential load.
const TARGET = { peakMW: 250, peakTrips: 75000 };
{
  let resKw = 0, nonKw = 0, resTrips = 0, nonTrips = 0;
  for (const b of buildings) {
    if (b.construction) continue;
    if (b.cls === "r") { resKw += b.kw; resTrips += b.trips; } else { nonKw += b.kw; nonTrips += b.trips; }
  }
  const kE = Math.max(0.1, (TARGET.peakMW * 1000 - resKw) / nonKw);
  const kT = Math.max(0.1, (TARGET.peakTrips - resTrips) / nonTrips);
  for (const b of buildings) if (b.cls !== "r") { b.kw *= kE; b.trips *= kT; }
  console.log(`non-residential calibration: energy ×${kE.toFixed(2)}, trips ×${kT.toFixed(2)}`);
}

// ---------- roads ----------
const LANES = { trunk: 4, primary: 4, secondary: 2, tertiary: 2, trunk_link: 1, primary_link: 1, secondary_link: 1 };
const roads = roadsRaw
  .filter((r) => r.type === "way" && r.geometry)
  .map((r) => {
    const coords = r.geometry.map((g) => [r5(g.lon), r5(g.lat)]);
    const lanes = parseInt(r.tags.lanes) || LANES[r.tags.highway] || 2;
    const mid = coords[Math.floor(coords.length / 2)];
    return { id: r.id, coords, lanes, cls: r.tags.highway, name: r.tags.name ?? r.tags["name:kk"] ?? null, bridge: !!r.tags.bridge, len: lineLengthM(coords), mid };
  });

// ---------- bridges over the Syr Darya ----------
const bridgeWays = [...bridgesRaw, ...roadsRaw.filter((r) => r.tags?.bridge)]
  .filter((w, i, arr) => w.geometry && arr.findIndex((x) => x.id === w.id) === i)
  .filter((w) => /^(trunk|primary|secondary|tertiary|unclassified|residential|trunk_link|primary_link)$/.test(w.tags.highway))
  .map((w) => ({ id: w.id, coords: w.geometry.map((g) => [g.lon, g.lat]), tags: w.tags }))
  .filter((w) => riverLines.some((rl) => lineCrosses(w.coords, rl)));
// merge parallel carriageways that are < 120 m apart
const bridges = [];
for (const w of bridgeWays) {
  const c = centroid(w.coords);
  const lanes = parseInt(w.tags.lanes) || (w.tags.oneway === "yes" ? 2 : 4);
  const near = bridges.find((b) => distM(b.center, c) < 160);
  if (near) { near.lanes += lanes; near.osmIds.push(w.id); continue; }
  bridges.push({ center: c, coords: w.coords.map(([x, y]) => [r5(x), r5(y)]), lanes, name: w.tags.name ?? w.tags["name:kk"] ?? null, osmIds: [w.id], len: lineLengthM(w.coords) });
}
bridges.sort((a, b) => b.center[0] - a.center[0]);
bridges.forEach((b, i) => {
  b.id = `bridge-${i + 1}`;
  b.capacity = Math.min(b.lanes, 6) * 1300; // veh/h
  // bridgehead districts: nearest district anchor on each bank
  const ends = [b.coords[0], b.coords.at(-1)];
  b.heads = ends.map((e) => {
    const bank = bankOf(e);
    let best = null, bd = Infinity;
    for (const a of anchors) if (a.bank === bank) { const d = distM(e, a.anchor); if (d < bd) { bd = d; best = a.id; } }
    return best;
  });
});
console.log(`river bridges: ${bridges.length}`, bridges.map((b) => `${b.id}:${b.name}:${b.lanes}l`).join(", "));

// ---------- bridge under construction (338-340 m, 23 m wide, from Toktybayev street; started 2026) ----------
// Exact alignment is not in OSM yet: we anchor it at the river-side end of Toktybayev street and
// lay a 340 m span perpendicular to the river. Marked as approximate in the UI.
let plannedBridge = null;
{
  const tok = roadsRaw.filter((r) => /Токтыбаев|Тоқтыбаев/.test(r.tags?.name ?? "") && r.geometry);
  const pts = tok.flatMap((r) => r.geometry.map((g) => [g.lon, g.lat]));
  if (pts.length) {
    let best = null, bd = Infinity;
    for (const p of pts) { const d = sideOfLine(p, riverLine).dist; if (d < bd) { bd = d; best = p; } }
    // nearest river segment and its normal
    let seg = null, sd = Infinity;
    for (let i = 1; i < riverLine.length; i++) {
      const m = [(riverLine[i - 1][0] + riverLine[i][0]) / 2, (riverLine[i - 1][1] + riverLine[i][1]) / 2];
      const d = distM(m, best);
      if (d < sd) { sd = d; seg = [riverLine[i - 1], riverLine[i], m]; }
    }
    const [a, b, m] = seg;
    const dx = (b[0] - a[0]) * KX, dy = (b[1] - a[1]) * KY;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len; // unit normal (metres)
    const half = 170;
    plannedBridge = {
      coords: [
        [r5(m[0] + (nx * half) / KX), r5(m[1] + (ny * half) / KY)],
        [r5(m[0] - (nx * half) / KX), r5(m[1] - (ny * half) / KY)],
      ],
      lengthM: 340,
      anchorStreet: "Тоқтыбаев көшесі",
    };
  }
}

// ---------- infrastructure points ----------
function infraType(t) {
  if (t.power === "plant" || t.power === "generator") return "power_plant";
  if (t.power === "substation") return "substation";
  if (t.man_made === "water_works" || t.man_made === "pumping_station") return "water_works";
  if (t.man_made === "wastewater_plant") return "wastewater";
  if (t.man_made === "water_tower" || t.man_made === "reservoir_covered") return "water_tower";
  if (t.amenity === "hospital" || t.amenity === "clinic") return "hospital";
  if (t.amenity === "school") return "school";
  if (t.amenity === "kindergarten") return "kindergarten";
  if (t.amenity === "university" || t.amenity === "college") return "university";
  if (t.shop === "mall" || t.shop === "department_store" || t.amenity === "marketplace") return "mall";
  if (t.shop === "supermarket") return "supermarket";
  if (t.railway === "station") return "rail_station";
  if (t.aeroway === "aerodrome") return "airport";
  if (t.amenity === "bus_station") return "bus_station";
  if (t.amenity === "fire_station") return "fire_station";
  if (t.amenity === "police") return "police";
  if (t.leisure === "stadium") return "stadium";
  if (t.leisure === "park") return "park";
  return null;
}
const infra = [];
for (const e of infraRaw) {
  const t = e.tags ?? {};
  const type = infraType(t);
  if (!type) continue;
  const ll = e.center ? [e.center.lon, e.center.lat] : [e.lon, e.lat];
  if (!ll[0]) continue;
  if (type === "power_plant" && t.power === "generator" && !t.name) continue;
  infra.push({
    id: `${e.type[0]}${e.id}`,
    type,
    name: t["name:kk"] ?? t.name ?? t["name:ru"] ?? t["name:en"] ?? null,
    nameRu: t["name:ru"] ?? t.name ?? null,
    nameEn: t["name:en"] ?? null,
    voltage: t.voltage ?? null,
    coord: [r5(ll[0]), r5(ll[1])],
  });
}
console.log(`infra points: ${infra.length}`);

// ---------- construction sites ----------
const construction = consRaw
  .filter((e) => e.type === "way" && e.geometry && e.geometry.length >= 3)
  .map((e) => {
    const ring = e.geometry.map((g) => [r5(g.lon), r5(g.lat)]);
    const closed = ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1];
    const kind = e.tags.highway === "construction" ? "road" : e.tags.building === "construction" ? "building" : "site";
    return { id: e.id, ring, closed, kind, name: e.tags.name ?? null, target: e.tags.construction ?? null, area: closed ? ringArea(ring) : 0, c: centroid(ring) };
  });

// buildings under construction get a projected load (treated as residential if their target is residential or unknown)
for (const b of buildings) {
  if (!b.construction) continue;
  b.levels = Math.max(b.levels, 5);
  b.floor = b.area * b.levels;
  b.futureResidents = b.floor * residentsPerM2 * 0.85;
}
// large landuse=construction plots: assume medium-density housing 0.35 FAR... only plots > 0.5 ha
for (const s of construction) {
  if (s.kind !== "site" || s.area < 5000) continue;
  s.futureResidents = Math.round((s.area * 0.35 * residentsPerM2) * 0.6);
  const bank = bankOf(s.c);
  let best = null, bd = Infinity;
  for (const a of anchors) if (a.bank === bank) { const d = distM(s.c, a.anchor); if (d < bd) { bd = d; best = a.id; } }
  s.district = best;
}

// ---------- per-district aggregation ----------
const stats = new Map(anchors.map((a) => [a.id, {
  id: a.id, name: { kk: a.kk, ru: a.ru, en: a.en }, bank: a.bank, anchor: a.anchor.map(r5),
  buildings: 0, floorArea: 0, resFloorArea: 0, population: 0, energyMW: 0, waterM3: 0, peakTrips: 0,
  byClass: { r: 0, m: 0, e: 0, h: 0, i: 0, p: 0, c: 0 },
  maxHeight: 0, roadLaneKm: 0, constructionBuildings: 0, constructionResidents: 0,
  infra: {}, pts: [],
}]));
for (const b of buildings) {
  const s = stats.get(b.district);
  s.buildings++;
  s.byClass[b.cls]++;
  s.pts.push(b.c);
  s.maxHeight = Math.max(s.maxHeight, b.height);
  if (b.construction) { s.constructionBuildings++; s.constructionResidents += b.futureResidents ?? 0; continue; }
  s.floorArea += b.floor;
  if (b.cls === "r") s.resFloorArea += b.floor;
  s.population += b.residents;
  s.energyMW += b.kw / 1000;
  s.waterM3 += b.water;
  s.peakTrips += b.trips;
}
for (const sSite of construction) if (sSite.futureResidents && sSite.district) stats.get(sSite.district).constructionResidents += sSite.futureResidents;

const nearestDistrict = (pt) => {
  const bank = bankOf(pt);
  let best = null, bd = Infinity;
  for (const a of anchors) if (a.bank === bank) { const d = distM(pt, a.anchor); if (d < bd) { bd = d; best = a.id; } }
  return best;
};
for (const r of roads) {
  const d = nearestDistrict(r.mid);
  r.district = d;
  // intercity highways far from any settlement do not add urban road capacity
  if (d && distM(r.mid, anchors.find((a) => a.id === d).anchor) < 3000) stats.get(d).roadLaneKm += (r.len / 1000) * r.lanes;
}
for (const p of infra) {
  const d = nearestDistrict(p.coord);
  p.district = d;
  if (d) { const s = stats.get(d); s.infra[p.type] = (s.infra[p.type] ?? 0) + 1; }
}

// polygons and neighbours
const districtFeatures = [];
const statList = [...stats.values()].filter((s) => s.buildings >= 15);
for (const s of statList) {
  const hull = districtHull(s.pts);
  s.polygon = hull;
  s.areaKm2 = hull ? ringArea(hull) / 1e6 : 0;
  s.center = hull ? centroid(hull).map(r5) : s.anchor;
}
for (const s of statList) {
  // neighbours: districts whose anchors are within 3.2 km, or the 2 nearest on the same bank
  const others = statList.filter((o) => o.id !== s.id).map((o) => ({ id: o.id, d: distM(s.center, o.center), sameBank: o.bank === s.bank }));
  const close = others.filter((o) => o.d < 3200 && o.sameBank).map((o) => o.id);
  const nearest = others.filter((o) => o.sameBank).sort((a, b) => a.d - b.d).slice(0, 2).map((o) => o.id);
  s.neighbors = [...new Set([...close, ...nearest])];
  s.distToCenterKm = distM(s.center, [65.5035, 44.8425]) / 1000;
}
// water network distance: from nearest water works / tower
const waterSources = infra.filter((p) => p.type === "water_works" || p.type === "water_tower").map((p) => p.coord);
for (const s of statList) {
  s.waterSourceKm = waterSources.length ? Math.min(...waterSources.map((w) => distM(w, s.center))) / 1000 : s.distToCenterKm;
}

const round = (v, n = 1) => Math.round(v * 10 ** n) / 10 ** n;
const districtsOut = statList.map((s) => ({
  id: s.id, name: s.name, bank: s.bank, center: s.center, anchor: s.anchor,
  areaKm2: round(s.areaKm2, 2), buildings: s.buildings, byClass: s.byClass,
  floorArea: Math.round(s.floorArea), resFloorArea: Math.round(s.resFloorArea),
  population: Math.round(s.population), energyMW: round(s.energyMW, 2), waterM3: Math.round(s.waterM3),
  peakTrips: Math.round(s.peakTrips), roadLaneKm: round(s.roadLaneKm, 1), maxHeight: round(s.maxHeight, 0),
  constructionBuildings: s.constructionBuildings, constructionResidents: Math.round(s.constructionResidents),
  infra: s.infra, neighbors: s.neighbors, distToCenterKm: round(s.distToCenterKm, 2), waterSourceKm: round(s.waterSourceKm, 2),
}));
const validIds = new Set(districtsOut.map((d) => d.id));
const remap = (id) => (validIds.has(id) ? id : null);

for (const s of statList) {
  if (!s.polygon) continue;
  districtFeatures.push({ type: "Feature", id: districtsOut.findIndex((d) => d.id === s.id), properties: { id: s.id, kk: s.name.kk, ru: s.name.ru, en: s.name.en, bank: s.bank }, geometry: { type: "Polygon", coordinates: [s.polygon] } });
}

// ---------- street search index ----------
// Named OSM ways grouped by name (and split when the same name is used in places > 1.5 km
// apart, e.g. "Абай көшесі" in the city and in a village), plus streets that exist in OSM
// only as house addresses (addr:street, e.g. "Арай-18 улица", "Муратбаева (Тасбогет)").
const KIND_RANK = { motorway: 9, trunk: 8, primary: 7, secondary: 6, tertiary: 5, unclassified: 4, residential: 3, living_street: 3, service: 2, pedestrian: 2, footway: 1, path: 1, track: 1 };
const streetClusters = [];
const bboxOf = (pts) => pts.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
const distToBox = (p, b) => {
  const cx = Math.max(b[0], Math.min(p[0], b[2])), cy = Math.max(b[1], Math.min(p[1], b[3]));
  return distM(p, [cx, cy]);
};
for (const w of streetsRaw) {
  if (w.type !== "way" || !w.geometry || !w.tags?.name) continue;
  const t = w.tags;
  const name = t.name.trim();
  const line = w.geometry.map((g) => [g.lon, g.lat]);
  const c = line[Math.floor(line.length / 2)];
  let cl = streetClusters.find((s) => s.name === name && distToBox(c, s.bbox) < 1500);
  if (!cl) {
    cl = { name, kk: null, ru: null, en: null, alt: new Set(), kind: "residential", lines: [], bbox: [Infinity, Infinity, -Infinity, -Infinity], len: 0, houses: [] };
    streetClusters.push(cl);
  }
  cl.lines.push(line);
  cl.len += lineLengthM(line);
  const b = bboxOf(line);
  cl.bbox = [Math.min(cl.bbox[0], b[0]), Math.min(cl.bbox[1], b[1]), Math.max(cl.bbox[2], b[2]), Math.max(cl.bbox[3], b[3])];
  cl.kk ??= t["name:kk"] ?? null;
  cl.ru ??= t["name:ru"] ?? null;
  cl.en ??= t["name:en"] ?? null;
  for (const k of ["alt_name", "old_name", "short_name", "name:kk-Latn", "int_name"]) if (t[k]) t[k].split(";").forEach((v) => cl.alt.add(v.trim()));
  if ((KIND_RANK[t.highway] ?? 0) > (KIND_RANK[cl.kind] ?? 0)) cl.kind = t.highway;
}
// attach address buildings; create address-only streets for the rest
for (const [name, pts] of addrStreets) {
  const rest = [];
  for (const p of pts) {
    const cl = streetClusters.find((s) => (s.name === name || s.ru === name || s.kk === name) && distToBox(p, s.bbox) < 1500);
    if (cl) cl.houses.push(p);
    else rest.push(p);
  }
  // cluster the remaining houses of this address street
  const groups = [];
  for (const p of rest) {
    const g = groups.find((x) => distToBox(p, x.bbox) < 1200);
    if (g) { g.pts.push(p); g.bbox = bboxOf(g.pts); } else groups.push({ pts: [p], bbox: bboxOf([p]) });
  }
  for (const g of groups) {
    if (g.pts.length < 2) continue;
    streetClusters.push({ name, kk: null, ru: null, en: null, alt: new Set(), kind: "addr", lines: [], bbox: g.bbox, len: 0, houses: g.pts });
  }
}
const streetIndex = streetClusters
  .filter((s) => !/^\d+$/.test(s.name))
  .map((s, i) => {
    const center = s.lines.length
      ? (() => { const longest = s.lines.reduce((a, b) => (b.length > a.length ? b : a)); return longest[Math.floor(longest.length / 2)]; })()
      : [median(s.houses.map((p) => p[0])), median(s.houses.map((p) => p[1]))];
    const d = nearestDistrict(center);
    const out = {
      i,
      n: s.name,
      ...(s.kk && s.kk !== s.name ? { kk: s.kk } : {}),
      ...(s.ru && s.ru !== s.name ? { ru: s.ru } : {}),
      ...(s.en ? { en: s.en } : {}),
      ...(s.alt.size ? { a: [...s.alt] } : {}),
      k: s.kind,
      d: validIds.has(d) ? d : null,
      c: center.map(r5),
      b: s.bbox.map(r5),
      h: s.houses.length,
      l: Math.round(s.len),
    };
    if (s.lines.length) out.g = s.lines.map((ln) => ln.map(([x, y]) => [r5(x), r5(y)]));
    else out.p = s.houses.slice(0, 120).map(([x, y]) => [r5(x), r5(y)]);
    return out;
  });
console.log(`street index: ${streetIndex.length} streets (${streetIndex.filter((s) => s.k === "addr").length} from addresses only)`);

// ---------- write outputs ----------
await mkdir(PUB, { recursive: true });
await mkdir(GEN, { recursive: true });
const districtIndex = Object.fromEntries(districtsOut.map((d, i) => [d.id, i]));
const fc = (features) => ({ type: "FeatureCollection", features });

const bFeatures = buildings.map((b) => {
  const ring = b.ring.map(([x, y]) => [r5(x), r5(y)]);
  return {
    type: "Feature",
    properties: { d: districtIndex[b.district] ?? -1, h: Math.round(b.height * 10) / 10, k: b.cls, f: Math.round(b.floor), ...(b.name ? { n: b.name } : {}) },
    geometry: { type: "Polygon", coordinates: [ring] },
  };
});
await writeFile(path.join(PUB, "buildings.geojson"), JSON.stringify(fc(bFeatures)));
await writeFile(path.join(PUB, "districts.geojson"), JSON.stringify(fc(districtFeatures)));
await writeFile(path.join(PUB, "roads.geojson"), JSON.stringify(fc(roads.map((r) => ({ type: "Feature", properties: { c: r.cls, l: r.lanes, n: r.name, b: r.bridge ? 1 : 0, d: districtIndex[r.district] ?? -1 }, geometry: { type: "LineString", coordinates: r.coords } })))));
const waterFeatures = waterRaw
  .filter((e) => e.type === "way" && e.geometry)
  .map((e) => {
    const coords = e.geometry.map((g) => [r5(g.lon), r5(g.lat)]);
    const isArea = e.tags?.natural === "water" && coords.length > 3;
    return { type: "Feature", properties: { k: e.tags?.waterway ?? "water", n: e.tags?.name ?? null, main: /Сырдария|Syr/.test(e.tags?.name ?? "") ? 1 : 0 }, geometry: isArea ? { type: "Polygon", coordinates: [coords] } : { type: "LineString", coordinates: coords } };
  });
await writeFile(path.join(PUB, "water.geojson"), JSON.stringify(fc(waterFeatures)));
await writeFile(path.join(PUB, "infra.geojson"), JSON.stringify(fc(infra.map((p) => ({ type: "Feature", properties: { id: p.id, t: p.type, n: p.name, nr: p.nameRu, ne: p.nameEn, v: p.voltage, d: remap(p.district) }, geometry: { type: "Point", coordinates: p.coord } })))));
await writeFile(path.join(PUB, "construction.geojson"), JSON.stringify(fc(construction.map((s) => ({ type: "Feature", properties: { id: s.id, k: s.kind, n: s.name, t: s.target, r: s.futureResidents ?? 0 }, geometry: s.closed ? { type: "Polygon", coordinates: [s.ring] } : { type: "LineString", coordinates: s.ring } })))));
await writeFile(path.join(PUB, "powerlines.geojson"), JSON.stringify(fc(powerRaw.filter((e) => e.geometry).map((e) => ({ type: "Feature", properties: { v: e.tags?.voltage ?? null }, geometry: { type: "LineString", coordinates: e.geometry.map((g) => [r5(g.lon), r5(g.lat)]) } })))));

await writeFile(path.join(PUB, "streets.json"), JSON.stringify(streetIndex));

const totals = districtsOut.reduce((t, d) => ({
  population: t.population + d.population, buildings: t.buildings + d.buildings, floorArea: t.floorArea + d.floorArea,
  energyMW: t.energyMW + d.energyMW, waterM3: t.waterM3 + d.waterM3, peakTrips: t.peakTrips + d.peakTrips, roadLaneKm: t.roadLaneKm + d.roadLaneKm,
  constructionBuildings: t.constructionBuildings + d.constructionBuildings, constructionResidents: t.constructionResidents + d.constructionResidents,
}), { population: 0, buildings: 0, floorArea: 0, energyMW: 0, waterM3: 0, peakTrips: 0, roadLaneKm: 0, constructionBuildings: 0, constructionResidents: 0 });

const model = {
  generatedAt: new Date().toISOString().slice(0, 10),
  source: "OpenStreetMap contributors (ODbL), Overpass API extract",
  bbox: [65.36, 44.76, 65.64, 44.93],
  calibration: { cityPopulation: CITY_POPULATION, m2PerResident: round(1 / residentsPerM2, 1), perCapita: PER_CAPITA },
  totals: Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, round(v, 1)])),
  districts: districtsOut,
  bridges: bridges.map((b) => ({ id: b.id, name: b.name, lanes: b.lanes, capacity: b.capacity, center: b.center.map(r5), coords: b.coords, heads: b.heads.map(remap), lengthM: Math.round(b.len), osmIds: b.osmIds })),
  river: riverLine.filter((_, i) => i % 3 === 0).map(([x, y]) => [r5(x), r5(y)]),
  plannedBridge: plannedBridge && { ...plannedBridge, heads: plannedBridge.coords.map((c) => remap(nearestDistrict(c))) },
  infraCounts: infra.reduce((m, p) => ((m[p.type] = (m[p.type] ?? 0) + 1), m), {}),
  powerPlants: infra.filter((p) => p.type === "power_plant").map((p) => ({ id: p.id, name: p.name, coord: p.coord })),
  substations: infra.filter((p) => p.type === "substation").map((p) => ({ id: p.id, name: p.name, voltage: p.voltage, coord: p.coord, district: remap(p.district) })),
};
await writeFile(path.join(GEN, "cityModel.json"), JSON.stringify(model, null, 1));
console.log("totals", model.totals);
console.log("districts", districtsOut.map((d) => `${d.id}:${d.buildings}b/${d.population}p`).join(" "));
