/**
 * Qyzylorda Twin – multi-layer urban simulation engine.
 *
 * Inputs: the OSM-derived city model (every building aggregated per microdistrict),
 * scenario parameters and user-placed / planned infrastructure objects.
 * Outputs: per-district transport, water, energy and combined stress, bridge loads
 * and the city energy balance.
 *
 * Spillover physics:
 *  - transport: 35 % of right-bank trips leave their district (half to the centre, half to
 *    neighbours); left-bank trips cross the Syr Darya and are routed over open bridges by
 *    capacity / distance, loading both bridgehead districts; bridge overflow queues back.
 *  - energy: when a district's substations pass 92 % utilisation, 35 % of the excess is
 *    transferred to neighbouring feeders.
 *  - water: one shared supply system; districts far from water works lose pressure first.
 */
import { CITY, DISTRICTS, DISTRICT_BY_ID, ENERGY, TRANSPORT, WATER, plannedProjects, type DistrictBase } from "@/data/kyzylordaData";
import { INFRA_BY_TYPE, type PlacedObject } from "@/data/infrastructure";

export interface ScenarioParams {
  targetDistrict: string; // "all" | district id
  populationDelta: number;
  temperature: number;
  solarOffset: number; // % rooftop solar
  transportOpt: number; // % public transport optimisation
  hour: number; // 0..23
  closedBridges: string[];
  includeConstruction: boolean;
  newChpOnline: boolean;
  aralOnline: boolean;
  energyDelta: number; // % extra demand (AI adjustments)
  waterDelta: number;
  transportDelta: number;
  objects: PlacedObject[];
}

export const BASELINE_PARAMS: ScenarioParams = {
  targetDistrict: "all",
  populationDelta: 0,
  temperature: 30,
  solarOffset: 0,
  transportOpt: 0,
  hour: 18,
  closedBridges: [],
  includeConstruction: false,
  newChpOnline: true,
  aralOnline: true,
  energyDelta: 0,
  waterDelta: 0,
  transportDelta: 0,
  objects: [],
};

export interface DistrictResult {
  id: string;
  population: number;
  transport: { congestion: number; speed: number; vehicles: number; flow: number; capacity: number };
  water: { consumption: number; pressure: number; reserve: number; stress: number };
  energy: { loadMW: number; capacityMW: number; utilization: number; peakRisk: number };
  stress: number;
}

export interface BridgeResult {
  id: string;
  name: string | null;
  flow: number;
  capacity: number;
  load: number;
  closed: boolean;
  planned: boolean;
  coords: [number, number][];
  heads: string[];
}

export interface SimResult {
  districts: Record<string, DistrictResult>;
  bridges: BridgeResult[];
  city: {
    population: number;
    stress: number;
    congestion: number;
    speed: number;
    waterM3: number;
    waterCapacity: number;
    waterReserve: number;
    energyMW: number;
    gridUtilization: number;
    transportLoad: number;
    waterLoad: number;
    energyLoad: number;
    balance: { demandMW: number; newChpMW: number; legacyChpMW: number; objectsGenMW: number; rooftopMW: number; aralMW: number; aralToCityMW: number; importMW: number };
  };
}

// ---------- profiles ----------
const ENERGY_HOUR = [0.55, 0.5, 0.48, 0.47, 0.48, 0.55, 0.68, 0.8, 0.86, 0.88, 0.9, 0.92, 0.95, 0.97, 0.98, 0.98, 0.97, 0.96, 0.97, 0.99, 1.0, 0.97, 0.85, 0.68];
const TRAFFIC_HOUR = [0.12, 0.08, 0.06, 0.06, 0.08, 0.2, 0.48, 0.86, 1.0, 0.8, 0.66, 0.66, 0.72, 0.74, 0.7, 0.72, 0.82, 0.94, 1.0, 0.86, 0.62, 0.44, 0.3, 0.2];
const WATER_HOUR = [0.35, 0.3, 0.28, 0.28, 0.32, 0.5, 0.82, 1.0, 0.92, 0.8, 0.74, 0.74, 0.78, 0.76, 0.72, 0.72, 0.76, 0.84, 0.92, 0.96, 0.94, 0.8, 0.6, 0.45];
export function solarProfile(hour: number): number {
  // Kyzylorda: sunrise ~6, sunset ~20 in summer; peak at solar noon ~13:30 local
  const x = (hour + 0.5 - 6) / 14;
  if (x <= 0 || x >= 1) return 0;
  return Math.pow(Math.sin(Math.PI * x), 1.3);
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

function energyTempFactor(t: number) {
  const f = (x: number) => 1 + Math.max(0, x - 24) * 0.028 + Math.max(0, 5 - x) * 0.012;
  return f(t) / f(30);
}
function waterTempFactor(t: number) {
  return clamp(1 + 0.022 * (t - 30), 0.68, 1.5);
}

function lineLengthKm(c: [number, number][]) {
  let s = 0;
  for (let i = 1; i < c.length; i++) {
    const dx = (c[i][0] - c[i - 1][0]) * 78.9;
    const dy = (c[i][1] - c[i - 1][1]) * 111.2;
    s += Math.hypot(dx, dy);
  }
  return s;
}
function distKm(a: [number, number], b: [number, number]) {
  return Math.hypot((a[0] - b[0]) * 78.9, (a[1] - b[1]) * 111.2);
}

const PER_CAPITA = CITY.calibration.perCapita;
const NEW_RES_KW = PER_CAPITA.kw * 1.1; // new housing: more AC per resident
const CENTER_ID = DISTRICT_BY_ID["ortalyk"] ? "ortalyk" : DISTRICTS[0].id;

/** Busiest bridge at baseline – used by the "bridge closure" preset. */
export function busiestBridgeId(): string {
  const base = simulate(BASELINE_PARAMS);
  return [...base.bridges].sort((a, b) => b.flow - a.flow)[0]?.id ?? CITY.bridges[0]?.id ?? "";
}

let ROAD_K: number | null = null; // veh/h per lane-km, calibrated once

export function simulate(p: ScenarioParams): SimResult {
  const objects = [...p.objects, ...(p.includeConstruction ? plannedProjects() : [])];
  const targets = p.targetDistrict === "all" ? null : p.targetDistrict;
  const totalPop = DISTRICTS.reduce((s, d) => s + d.population, 0);
  const h = ((Math.round(p.hour) % 24) + 24) % 24;

  // ---- per district demand ----
  type Acc = { pop: number; addRes: number; energy: number; water: number; trips: number; capE: number; laneKm: number; cooling: number };
  const acc: Record<string, Acc> = {};
  for (const d of DISTRICTS) {
    acc[d.id] = { pop: d.population, addRes: 0, energy: d.energyMW, water: d.waterM3, trips: d.peakTrips, capE: d.energyMW * 1.38 + (d.infra.substation ?? 0) * 4, laneKm: d.roadLaneKm, cooling: 0 };
  }
  const addResidents = (id: string, n: number) => {
    const a = acc[id];
    if (!a) return;
    a.addRes += n;
  };
  if (p.populationDelta) {
    if (targets) addResidents(targets, p.populationDelta);
    else for (const d of DISTRICTS) addResidents(d.id, (p.populationDelta * d.population) / totalPop);
  }
  if (p.includeConstruction) for (const d of DISTRICTS) addResidents(d.id, d.constructionResidents);

  // objects
  let objGen = 0, objSolarMWp = 0, waterCapAdd = 0, reusePct = 0;
  const extraBridges: { id: string; capacity: number; center: [number, number]; heads: string[]; planned: boolean; coords: [number, number][]; name: string | null }[] = [];
  for (const o of objects) {
    const spec = INFRA_BY_TYPE[o.type];
    const s = o.scale;
    const ds = o.districts.filter((id) => acc[id]);
    const share = ds.length ? 1 / ds.length : 0;
    for (const id of ds) {
      const a = acc[id];
      a.energy += spec.demand.energyMW * s * share;
      a.water += spec.demand.waterM3 * s * share;
      a.trips += spec.demand.trips * s * share;
      if (spec.demand.residents) addResidents(id, spec.demand.residents * s * share);
      if (spec.supply.gridCapacityMW) a.capE += spec.supply.gridCapacityMW * s * share;
      if (spec.supply.coolingPct) a.cooling += spec.supply.coolingPct * s * share;
    }
    if (o.type === "chp") objGen += (spec.supply.generationMW ?? 0) * s;
    if (o.type === "solar") objSolarMWp += (spec.supply.generationMW ?? 0) * s;
    if (spec.supply.waterCapacityM3) waterCapAdd += spec.supply.waterCapacityM3 * s;
    if (spec.supply.reusePct) reusePct += spec.supply.reusePct * s;
    if (o.type === "road" && o.coords.length >= 2) {
      const km = lineLengthKm(o.coords);
      const lanes = (spec.supply.lanes ?? 4) * s;
      for (const id of ds) acc[id].laneKm += km * lanes * share;
    }
    if (o.type === "bridge" && o.coords.length >= 2) {
      const lanes = Math.round((spec.supply.lanes ?? 4) * s);
      const center: [number, number] = [(o.coords[0][0] + o.coords[1][0]) / 2, (o.coords[0][1] + o.coords[1][1]) / 2];
      extraBridges.push({ id: o.id, capacity: Math.min(lanes, 8) * 1300, center, heads: ds, planned: !!o.planned, coords: o.coords, name: o.label?.kk ?? null });
    }
  }
  reusePct = Math.min(reusePct, 15);

  // apply residents + AI deltas
  for (const d of DISTRICTS) {
    const a = acc[d.id];
    a.pop += a.addRes;
    a.energy += (a.addRes * NEW_RES_KW) / 1000;
    a.water += a.addRes * PER_CAPITA.water;
    a.trips += a.addRes * PER_CAPITA.trips;
    const hit = !targets || targets === d.id;
    if (hit) {
      a.energy *= 1 + p.energyDelta / 100;
      a.water *= 1 + p.waterDelta / 100;
      a.trips *= 1 + p.transportDelta / 100;
    }
  }

  // ---- transport ----
  const tripFactor = TRAFFIC_HOUR[h] * (1 - (p.transportOpt / 100) * 0.55) * (p.temperature >= 40 ? 0.95 : 1) * (p.temperature <= -15 ? 1.06 : 1);
  const own: Record<string, number> = {};
  const load: Record<string, number> = {};
  const cross: Record<string, number> = {};
  for (const d of DISTRICTS) {
    own[d.id] = acc[d.id].trips * tripFactor;
    load[d.id] = 0;
  }
  for (const d of DISTRICTS) {
    const o = own[d.id];
    if (d.bank === "left") {
      cross[d.id] = o * TRANSPORT.crossRiverShareLeft;
      const rest = o - cross[d.id];
      load[d.id] += rest * 0.7;
      spread(d, rest * 0.3, load);
    } else {
      cross[d.id] = o * TRANSPORT.crossRiverShareRight;
      const rest = o - cross[d.id];
      load[d.id] += rest * 0.65;
      const ext = rest * 0.35;
      if (d.id !== CENTER_ID && load[CENTER_ID] !== undefined) {
        load[CENTER_ID] += ext * 0.5;
        spread(d, ext * 0.5, load);
      } else spread(d, ext, load);
    }
  }
  // bridges
  const bridges: BridgeResult[] = [];
  const bridgeDefs = [
    ...CITY.bridges.map((b) => ({ id: b.id, capacity: b.capacity, center: b.center, heads: b.heads.filter((x): x is string => !!x), planned: false, coords: b.coords, name: b.name })),
    ...extraBridges,
  ];
  const open = bridgeDefs.filter((b) => !p.closedBridges.includes(b.id));
  const flows: Record<string, number> = {};
  for (const b of bridgeDefs) flows[b.id] = 0;
  for (const d of DISTRICTS) {
    const c = cross[d.id];
    if (!c || !open.length) continue;
    const w = open.map((b) => b.capacity / Math.pow(0.6 + distKm(d.center, b.center), 1.6));
    const sw = w.reduce((s, x) => s + x, 0);
    open.forEach((b, i) => (flows[b.id] += (c * w[i]) / sw));
  }
  // capacity-constrained rebalancing: overflow moves to bridges with spare capacity (2 passes)
  for (let pass = 0; pass < 2; pass++) {
    let overflow = 0;
    for (const b of open) if (flows[b.id] > b.capacity * 1.05) { overflow += flows[b.id] - b.capacity * 1.05; flows[b.id] = b.capacity * 1.05; }
    const spare = open.map((b) => Math.max(0, b.capacity * 1.05 - flows[b.id]));
    const ss = spare.reduce((s, x) => s + x, 0);
    if (overflow <= 0) break;
    if (ss <= 0) { open.forEach((b) => (flows[b.id] += overflow / open.length)); break; }
    const moved = Math.min(overflow, ss);
    open.forEach((b, i) => (flows[b.id] += (moved * spare[i]) / ss));
    if (overflow > moved) open.forEach((b) => (flows[b.id] += (overflow - moved) / open.length));
  }
  for (const b of bridgeDefs) {
    const closed = p.closedBridges.includes(b.id);
    const f = closed ? 0 : flows[b.id];
    const over = Math.max(0, f - b.capacity);
    for (const hd of b.heads) if (load[hd] !== undefined) load[hd] += f * 0.45 + over * 0.9;
    bridges.push({ id: b.id, name: b.name, flow: f, capacity: b.capacity, load: closed ? 0 : (100 * f) / b.capacity, closed, planned: b.planned, coords: b.coords, heads: b.heads });
  }
  if (ROAD_K === null) ROAD_K = calibrateRoadK();
  const k = ROAD_K;

  // ---- energy ----
  const tempE = energyTempFactor(p.temperature);
  const sun = solarProfile(h);
  const afternoonAC = p.temperature > 30 && h >= 12 && h <= 18 ? 1 + (p.temperature - 30) * 0.012 : 1;
  const eLoad: Record<string, number> = {};
  let rooftopTotal = 0;
  for (const d of DISTRICTS) {
    const a = acc[d.id];
    let L = a.energy * ENERGY_HOUR[h] * tempE * afternoonAC;
    L *= 1 - (a.cooling / 100) * Math.max(0, tempE - 0.85);
    const roof = L * (p.solarOffset / 100) * sun * 0.9;
    rooftopTotal += roof;
    eLoad[d.id] = Math.max(0, L - roof);
  }
  // feeder spillover
  const eFinal: Record<string, number> = { ...eLoad };
  for (const d of DISTRICTS) {
    const cap = acc[d.id].capE;
    const excess = eLoad[d.id] - cap * 0.92;
    if (excess > 0 && d.neighbors.length) {
      const moved = excess * 0.35;
      eFinal[d.id] -= moved;
      const nbs = d.neighbors.filter((n) => eFinal[n] !== undefined);
      for (const n of nbs) eFinal[n] += moved / nbs.length;
    }
  }

  // ---- water ----
  const tempW = waterTempFactor(p.temperature);
  const baseWaterTotal = DISTRICTS.reduce((s, d) => s + d.waterM3, 0);
  const waterCap = baseWaterTotal * WATER.capacityFactor + waterCapAdd;
  const cons: Record<string, number> = {};
  let waterTotal = 0;
  for (const d of DISTRICTS) {
    cons[d.id] = acc[d.id].water * tempW * (1 - reusePct / 100);
    waterTotal += cons[d.id];
  }
  const wUtil = waterTotal / waterCap;
  const maxSrc = Math.max(...DISTRICTS.map((d) => d.waterSourceKm), 1);

  // ---- assemble ----
  const out: Record<string, DistrictResult> = {};
  let popSum = 0, stressW = 0, congW = 0, congSum = 0, speedW = 0, eSum = 0, capSum = 0;
  for (const d of DISTRICTS) {
    const a = acc[d.id];
    const capT = k * a.laneKm + 0.8 * d.peakTrips * TRAFFIC_HOUR[18];
    const vc = load[d.id] / Math.max(capT, 1);
    const congestion = clamp(vc * 100, 0, 180);
    const speed = clamp(TRANSPORT.freeFlowKmh / (1 + 0.15 * Math.pow(vc, 4)), 5, TRANSPORT.freeFlowKmh);
    const vehicles = a.pop * TRANSPORT.carOwnership * TRAFFIC_HOUR[h] * 0.42 + (load[d.id] * 2.5) / speed;

    const util = eFinal[d.id] / a.capE;
    const peakRisk = 100 / (1 + Math.exp(-(util - 0.95) * 14));

    const srcNorm = d.waterSourceKm / maxSrc;
    const growth = cons[d.id] / Math.max(d.waterM3 * waterTempFactor(30), 1) - 1;
    const pressure = clamp(100 - 70 * Math.max(0, wUtil * WATER_HOUR[h] * 1.15 - 0.5) * (1 + 0.45 * srcNorm) - Math.max(0, growth) * 25, 12, 100);
    const wStress = clamp(wUtil * 100 * (0.8 + 0.3 * srcNorm) * Math.pow(1 + Math.max(0, growth), 0.4), 0, 180);
    const reserve = clamp((1 - wUtil) * 100, -50, 100);

    const stress = clamp(0.4 * Math.min(congestion, 150) + 0.3 * Math.min(util * 100, 150) + 0.3 * Math.min(wStress, 150), 0, 150);
    out[d.id] = {
      id: d.id,
      population: a.pop,
      transport: { congestion, speed, vehicles, flow: load[d.id], capacity: capT },
      water: { consumption: cons[d.id], pressure, reserve, stress: wStress },
      energy: { loadMW: eFinal[d.id], capacityMW: a.capE, utilization: util * 100, peakRisk },
      stress,
    };
    popSum += a.pop;
    stressW += stress * a.pop;
    congW += congestion * load[d.id];
    congSum += load[d.id];
    speedW += speed * load[d.id];
    eSum += eFinal[d.id];
    capSum += a.capE;
  }

  // ---- city energy balance ----
  const losses = 1.08;
  const demandMW = eSum * losses;
  const newChpMW = p.newChpOnline ? ENERGY.newChpMW : 0;
  const legacyChpMW = ENERGY.legacyChpMW;
  const objectsGenMW = objGen + objSolarMWp * sun * 0.85;
  const aralMW = p.aralOnline ? ENERGY.aral.capacityMW * sun * 0.85 : 0;
  // Aral is ~370 km away: it feeds the regional / national grid, not the city's 10 kV feeders.
  // The city only "sees" it as a reduction of the import it must draw over 220 kV.
  const aralToCityMW = aralMW * (1 - ENERGY.aral.lossPct / 100);
  const importMW = demandMW - newChpMW - legacyChpMW - objectsGenMW - aralToCityMW;

  const transportLoad = congW / Math.max(congSum, 1);
  const energyLoad = (100 * eSum) / capSum;
  const waterLoad = wUtil * 100;
  return {
    districts: out,
    bridges,
    city: {
      population: popSum,
      stress: stressW / popSum,
      congestion: transportLoad,
      speed: speedW / Math.max(congSum, 1),
      waterM3: waterTotal,
      waterCapacity: waterCap,
      waterReserve: (1 - wUtil) * 100,
      energyMW: eSum,
      gridUtilization: energyLoad,
      transportLoad,
      waterLoad,
      energyLoad,
      balance: { demandMW, newChpMW, legacyChpMW, objectsGenMW, rooftopMW: rooftopTotal, aralMW, aralToCityMW, importMW },
    },
  };
}

function spread(d: DistrictBase, amount: number, load: Record<string, number>) {
  const nbs = d.neighbors.filter((n) => load[n] !== undefined);
  if (!nbs.length) {
    load[d.id] += amount;
    return;
  }
  for (const n of nbs) load[n] += amount / nbs.length;
}

/** Calibrate road capacity so the baseline evening peak averages ~62 % v/c city-wide. */
function calibrateRoadK(): number {
  const base = baselineFlows();
  let num = 0, den = 0;
  for (const d of DISTRICTS) {
    const local = 0.8 * d.peakTrips * TRAFFIC_HOUR[18];
    num += Math.max(0, base[d.id] / 0.62 - local);
    den += d.roadLaneKm;
  }
  return den > 0 ? num / den : 500;
}

/** Baseline transport loading without capacity limits (used only for calibration). */
function baselineFlows(): Record<string, number> {
  const h = BASELINE_PARAMS.hour;
  const own: Record<string, number> = {};
  const load: Record<string, number> = {};
  for (const d of DISTRICTS) { own[d.id] = d.peakTrips * TRAFFIC_HOUR[h]; load[d.id] = 0; }
  const cross: Record<string, number> = {};
  for (const d of DISTRICTS) {
    const o = own[d.id];
    if (d.bank === "left") {
      cross[d.id] = o * TRANSPORT.crossRiverShareLeft;
      const rest = o - cross[d.id];
      load[d.id] += rest * 0.7;
      spread(d, rest * 0.3, load);
    } else {
      cross[d.id] = o * TRANSPORT.crossRiverShareRight;
      const rest = o - cross[d.id];
      load[d.id] += rest * 0.65;
      const ext = rest * 0.35;
      if (d.id !== CENTER_ID && load[CENTER_ID] !== undefined) { load[CENTER_ID] += ext * 0.5; spread(d, ext * 0.5, load); } else spread(d, ext, load);
    }
  }
  const crossTotal = Object.values(cross).reduce((s, x) => s + x, 0);
  const capTotal = CITY.bridges.reduce((s, b) => s + b.capacity, 0) || 1;
  for (const b of CITY.bridges) {
    const f = (crossTotal * b.capacity) / capTotal;
    for (const hd of b.heads) if (hd && load[hd] !== undefined) load[hd] += f * 0.45;
  }
  return load;
}

// ---------- helpers for UI ----------
export type LayerId = "stress" | "transport" | "water" | "energy";

export function layerValue(r: DistrictResult, layer: LayerId): number {
  switch (layer) {
    case "transport": return r.transport.congestion;
    case "water": return r.water.stress;
    case "energy": return r.energy.utilization;
    default: return r.stress;
  }
}

export function stressColor(v: number): string {
  // emerald -> amber -> crimson
  const stops: [number, [number, number, number]][] = [
    [0, [16, 185, 129]],
    [45, [16, 185, 129]],
    [70, [245, 158, 11]],
    [90, [239, 68, 68]],
    [120, [190, 18, 60]],
  ];
  const x = clamp(v, 0, 120);
  for (let i = 1; i < stops.length; i++) {
    if (x <= stops[i][0]) {
      const [x0, c0] = stops[i - 1];
      const [x1, c1] = stops[i];
      const t = (x - x0) / (x1 - x0 || 1);
      const c = c0.map((v0, j) => Math.round(v0 + (c1[j] - v0) * t));
      return `rgb(${c[0]},${c[1]},${c[2]})`;
    }
  }
  return "rgb(190,18,60)";
}

export function riskFromStress(v: number): "low" | "medium" | "high" | "critical" {
  if (v < 55) return "low";
  if (v < 72) return "medium";
  if (v < 90) return "high";
  return "critical";
}
