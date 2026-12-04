# Qyzylorda Twin — Қызылорданың цифрлық егізі

AI-powered smart-city digital twin and urban scenario simulator for Kyzylorda, Kazakhstan.
Interface: **Қазақша** (default) / Русский / English.

> **Жаңа нысанды салмас бұрын оның көлікке, суға және энергияға әсерін бірнеше секундта көрсетеміз.**
> See the effect of a new mall, housing block, bridge or heatwave on traffic, water and power, district by district, before anything is built.

![AI analysis of a new mall and +10 000 residents in Aray](docs/screenshot-ai.png)

### Features

- 3D map of **43 349 OSM buildings**, 21 microdistricts, 4 Syr Darya bridges, 187 infrastructure objects
- Scenario simulator: population growth, heatwave, bridge closure, rooftop solar, public transport, time of day
- Build new infrastructure on the map (bridge, road, CHP, solar, substation, hospital, school, mall, water works…) and see the impact
- AI urban planner (Gemini 2.5 Flash with a strict JSON schema, local rule-based fallback): risk level, bottlenecks, 3 recommendations whose impact % is computed by re-running the simulation
- Voice input in Kazakh / Russian / English, geolocation ("my district"), street search across scripts
- No map API key needed; deploys to Vercel as is

### Deploy to Vercel

Import the GitHub repository in Vercel (framework: Next.js, defaults). Optionally add the `GEMINI_API_KEY` environment variable to enable Gemini analysis and server-side speech recognition.

## What is real

- **Every building** of the city comes from OpenStreetMap (Overpass API extract): footprint, type, levels/height → 3D `fill-extrusion`.
- **Microdistricts** use official names. Their centres are computed from OSM itself (place objects and address tags such as `Арай-18 улица`, `Шугыла микрорайон`, `… (Тасбогет)`); outlines are the building clusters of each district, computed separately for each Syr Darya bank.
- **Infrastructure** (bridges over the Syr Darya, CHP plants, 220 kV substations "Кызылординская", "Залинейная", "Промышленная", hospitals, schools, universities, malls, water towers, railway station, Korkyt Ata airport, power lines) comes from OSM.
- **Under construction**: OSM `building=construction` / `landuse=construction` sites, plus the new 340 m bridge from Toktybayev street (started 2026, alignment approximate) and the new 240 MW AKSA Energy CHP.
- **Aral solar plant (30 MW, commissioned 2 Dec 2026)** is modelled as regional generation ~370 km away: it reduces the city's import from the national grid, but does not relieve city substations / 10 kV feeders.

Load coefficients (kW, m³, trips per resident / m²) are calibrated model estimates, not utility measurements. Population is calibrated to ≈352k.

## Search, location, voice

- **Street search**: OSM street names plus `addr:street` of houses (`public/data/streets.json`), matched across Kazakh / Russian / Latin spellings.
- **Geolocation** (map button, bottom right): shows the user's position, microdistrict and nearest street; requires HTTPS (Vercel) or localhost. The AI understands "near me / осында / рядом со мной" as that microdistrict.
- **Voice input** (mic in the AI bar): the browser's Web Speech API in kk-KZ / ru-RU / en-US (Chrome, Edge, Safari). Where it is missing or fails and `GEMINI_API_KEY` is set, the clip is recorded and transcribed by Gemini via `/api/transcribe`. Spelled-out numbers ("он мың тұрғын", "сорок пять градусов") are understood.

## Run

```bash
npm install
cp .env.example .env.local   # optional: add GEMINI_API_KEY
npm run dev
```

Without `GEMINI_API_KEY` the `/api/analyze` route uses the local rule-based analyst (status pill: "Local Simulation AI").

## Refresh OSM data

```bash
npm run data:fetch -- --force   # downloads scripts/osm-raw/*.json from Overpass
npm run data:build              # writes public/data/*.geojson and src/data/generated/cityModel.json
```

## Structure

| Path | Role |
| --- | --- |
| `scripts/fetch-osm.mjs`, `scripts/build-city-model.mjs` | OSM download + city model build (buildings → districts, loads, roads, bridges) |
| `src/data/kyzylordaData.ts` | typed city model, energy facts, presets, planned projects, sources |
| `src/data/infrastructure.ts` | catalogue of buildable objects (bridge, road, CHP, solar, substation, hospital, school, …) |
| `src/lib/simulationEngine.ts` | transport / water / energy simulation with spillover and city energy balance |
| `src/lib/analysis.ts` | AI contract + local analyst (KZ/RU/EN keyword parser, counterfactual recommendations) |
| `src/app/api/analyze/route.ts` | Gemini `gemini-2.5-flash` with JSON schema, automatic local fallback |
| `src/components/*` | map (MapLibre, SSR disabled), scenario panel, infrastructure builder, analytics, AI analyst, about modal |

Data © OpenStreetMap contributors (ODbL). Basemap: OpenFreeMap vector tiles (no API key) with a custom dark style — CARTO raster tiles now require a key, so they are not used.
