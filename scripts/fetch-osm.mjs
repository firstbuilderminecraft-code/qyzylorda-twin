// Downloads raw OpenStreetMap data for Kyzylorda via the public Overpass API.
// Usage: node scripts/fetch-osm.mjs   (writes scripts/osm-raw/*.json)
// Data © OpenStreetMap contributors, ODbL.
import { mkdir, writeFile, access } from "node:fs/promises";
import path from "node:path";

const OUT = path.join(process.cwd(), "scripts", "osm-raw");
const BBOX = "44.76,65.36,44.93,65.64";
const ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

const QUERIES = {
  buildings: `[out:json][timeout:280];way["building"](${BBOX});out tags geom qt;`,
  places: `[out:json][timeout:100];(node["place"~"suburb|neighbourhood|quarter|village|hamlet"](${BBOX});way["place"~"suburb|neighbourhood|quarter"](${BBOX});relation["place"~"suburb|neighbourhood|quarter"](${BBOX}););out tags center;`,
  infra: `[out:json][timeout:200];(nwr["amenity"~"^(hospital|clinic|school|kindergarten|university|college|fire_station|police|bus_station|marketplace)$"](${BBOX});nwr["shop"~"^(mall|supermarket|department_store)$"](${BBOX});nwr["power"~"^(plant|substation|generator)$"](${BBOX});nwr["man_made"~"^(water_works|wastewater_plant|water_tower|reservoir_covered|pumping_station)$"](${BBOX});nwr["railway"="station"](${BBOX});nwr["aeroway"="aerodrome"](44.6,65.3,45.0,65.8);nwr["leisure"~"^(stadium|park)$"](${BBOX}););out tags center;`,
  roads: `[out:json][timeout:200];way["highway"~"^(trunk|primary|secondary|tertiary|trunk_link|primary_link|secondary_link)$"](${BBOX});out tags geom qt;`,
  water: `[out:json][timeout:200];(way["waterway"~"^(river|canal)$"](${BBOX});relation["natural"="water"](${BBOX});way["natural"="water"](${BBOX}););out tags geom qt;`,
  construction: `[out:json][timeout:200];(way["building"="construction"](${BBOX});way["landuse"="construction"](${BBOX});way["highway"="construction"](${BBOX}););out tags geom qt;`,
  bridges: `[out:json][timeout:200];way["bridge"]["highway"](${BBOX});out tags geom qt;`,
  powerlines: `[out:json][timeout:200];way["power"="line"](${BBOX});out tags geom qt;`,
  // every named street / road / lane (street search index)
  streets: `[out:json][timeout:250];way["highway"]["name"](${BBOX});out tags geom qt;`,
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function exists(p) {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

async function run(name, query, attempts = 8) {
  const file = path.join(OUT, `${name}.json`);
  if (await exists(file) && !process.argv.includes("--force")) {
    console.log(`skip ${name} (exists)`);
    return;
  }
  for (let attempt = 0; attempt < attempts; attempt++) {
    const url = ENDPOINTS[attempt % ENDPOINTS.length];
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "qyzylorda-twin/1.0" },
        body: "data=" + encodeURIComponent(query),
      });
      const text = await res.text();
      let valid = false;
      try {
        valid = res.ok && Array.isArray(JSON.parse(text).elements);
      } catch {
        valid = false; // truncated or HTML error page
      }
      if (valid) {
        await writeFile(file, text);
        console.log(`ok ${name} ${(text.length / 1024).toFixed(0)} KB`);
        return;
      }
      console.log(`retry ${name}: HTTP ${res.status}`);
    } catch (e) {
      console.log(`retry ${name}: ${e.message}`);
    }
    await sleep(5000 * (attempt + 1));
  }
  throw new Error(`failed to download ${name}`);
}

await mkdir(OUT, { recursive: true });

// Buildings are large: download them in 3x3 tiles and merge, so a dropped connection only
// costs one tile.
async function fetchBuildingsTiled() {
  const file = path.join(OUT, "buildings.json");
  if (await exists(file) && !process.argv.includes("--force")) {
    console.log("skip buildings (exists)");
    return;
  }
  const [s, w, n, e] = BBOX.split(",").map(Number);
  const N = 3;
  const seen = new Map();
  const { readFile } = await import("node:fs/promises");
  // a tile that keeps failing is split into 2x2 sub-tiles (up to 2 levels deep)
  async function tile(name, bbox, depth) {
    const bb = bbox.map((v) => v.toFixed(4)).join(",");
    try {
      await run(name, `[out:json][timeout:180];way["building"](${bb});out tags geom qt;`, depth < 2 ? 3 : 8);
    } catch (err) {
      if (depth >= 2) throw err;
      const [s0, w0, n0, e0] = bbox;
      const ms = (s0 + n0) / 2, mw = (w0 + e0) / 2;
      await tile(`${name}_a`, [s0, w0, ms, mw], depth + 1);
      await tile(`${name}_b`, [s0, mw, ms, e0], depth + 1);
      await tile(`${name}_c`, [ms, w0, n0, mw], depth + 1);
      await tile(`${name}_d`, [ms, mw, n0, e0], depth + 1);
      return;
    }
    for (const el of JSON.parse(await readFile(path.join(OUT, `${name}.json`), "utf8")).elements) seen.set(el.id, el);
  }
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      await tile(`buildings_${i}_${j}`, [s + ((n - s) * i) / N, w + ((e - w) * j) / N, s + ((n - s) * (i + 1)) / N, w + ((e - w) * (j + 1)) / N], 0);
    }
  }
  await writeFile(file, JSON.stringify({ elements: [...seen.values()] }));
  console.log(`ok buildings ${seen.size} ways`);
}

await fetchBuildingsTiled();
for (const [name, q] of Object.entries(QUERIES)) if (name !== "buildings") await run(name, q);
