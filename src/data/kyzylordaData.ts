import cityModelJson from "./generated/cityModel.json";
import type { L10n } from "@/lib/i18n";
import type { PlacedObject } from "./infrastructure";

export interface DistrictBase {
  id: string;
  name: L10n;
  bank: "right" | "left";
  center: [number, number];
  anchor: [number, number];
  areaKm2: number;
  buildings: number;
  byClass: Record<"r" | "m" | "e" | "h" | "i" | "p" | "c", number>;
  floorArea: number;
  resFloorArea: number;
  population: number;
  energyMW: number;
  waterM3: number;
  peakTrips: number;
  roadLaneKm: number;
  maxHeight: number;
  constructionBuildings: number;
  constructionResidents: number;
  infra: Record<string, number>;
  neighbors: string[];
  distToCenterKm: number;
  waterSourceKm: number;
}

export interface BridgeBase {
  id: string;
  name: string | null;
  lanes: number;
  capacity: number;
  center: [number, number];
  coords: [number, number][];
  heads: (string | null)[];
  lengthM: number;
  osmIds: number[];
}

export interface CityModel {
  generatedAt: string;
  source: string;
  bbox: [number, number, number, number];
  calibration: { cityPopulation: number; m2PerResident: number; perCapita: { kw: number; water: number; trips: number } };
  totals: Record<string, number>;
  districts: DistrictBase[];
  bridges: BridgeBase[];
  river: [number, number][];
  plannedBridge: { coords: [number, number][]; lengthM: number; anchorStreet: string; heads: (string | null)[] } | null;
  infraCounts: Record<string, number>;
  powerPlants: { id: string; name: string | null; coord: [number, number] }[];
  substations: { id: string; name: string | null; voltage: string | null; coord: [number, number]; district: string | null }[];
}

export const CITY = cityModelJson as unknown as CityModel;
export const DISTRICTS = CITY.districts;
export const DISTRICT_BY_ID: Record<string, DistrictBase> = Object.fromEntries(DISTRICTS.map((d) => [d.id, d]));

export const MAP_VIEW = { center: [65.4823, 44.8488] as [number, number], zoom: 12.2, pitch: 48, bearing: -15 };

/** Peak-hour shares used by the transport model. */
export const TRANSPORT = {
  carOwnership: 0.27, // vehicles per resident (Kyzylorda region, ~270 / 1000)
  crossRiverShareLeft: 0.55, // share of left-bank peak trips that cross the Syr Darya
  crossRiverShareRight: 0.06, // right-bank trips heading to the left-bank administrative centre
  freeFlowKmh: 52,
};

/** Energy system facts (sources in About modal). */
export const ENERGY = {
  /** New gas-fired CCGT CHP by AKSA Energy: 240 MW el / 277 Gcal/h, in 24/7 generation since 2026. */
  newChpMW: 240,
  /** Legacy CHP-6 units (1964, 80-90 % worn) – model estimate of available electric output. */
  legacyChpMW: 60,
  /** Aral solar plant, Plenitude Kazakhstan / BI Group, commissioned 2 Dec 2026. */
  aral: {
    capacityMW: 30,
    annualGWh: 55,
    capacityFactor: 55000 / (30 * 8760), // ≈ 0.21
    distanceKm: 370, // straight line Aral – Kyzylorda
    lossPct: 7, // 110/220 kV transmission losses over that distance (estimate)
    coord: [61.67, 46.8] as [number, number],
    landHa: 65,
    modules: 41000,
  },
  /** Other operating solar plants in Kyzylorda region (akimat: 11 plants, 151 MW incl. Aral). */
  regionalSolarMW: 151,
};

export const WATER = {
  /** daily supply capacity relative to baseline demand (calibrated estimate) */
  capacityFactor: 1.32,
};

/** Real projects shipped with the model as "planned" objects. */
export function plannedProjects(): PlacedObject[] {
  const list: PlacedObject[] = [];
  if (CITY.plannedBridge) {
    list.push({
      id: "planned-toktybayev-bridge",
      type: "bridge",
      coords: CITY.plannedBridge.coords,
      districts: CITY.plannedBridge.heads.filter((h): h is string => !!h),
      scale: 1,
      planned: true,
      label: {
        kk: "Жаңа көпір (Тоқтыбаев к., 340 м, салынуда)",
        ru: "Новый мост (ул. Токтыбаева, 340 м, строится)",
        en: "New bridge (Toktybayev St., 340 m, under construction)",
      },
    });
  }
  return list;
}

export interface Preset {
  id: string;
  name: L10n;
  params: Partial<import("@/lib/simulationEngine").ScenarioParams>;
}

export const PRESETS: Preset[] = [
  {
    id: "leftbank",
    name: { kk: "Сол жағалауда жаңа ТК (+10 000 тұрғын)", ru: "Новый ЖК на Левом берегу (+10 000 жителей)", en: "New housing on the Left Bank (+10,000 residents)" },
    params: { targetDistrict: "solzhagalau", populationDelta: 10000 },
  },
  {
    id: "heatwave",
    name: { kk: "Жазғы аптап +45°C", ru: "Летний зной +45°C", en: "Summer heatwave +45°C" },
    params: { temperature: 45, hour: 16 },
  },
  {
    id: "bridge",
    name: { kk: "Сырдария көпірін жөндеуге жабу", ru: "Закрытие моста через Сырдарью на ремонт", en: "Syr Darya bridge closed for repair" },
    params: { closedBridges: ["__busiest__"] },
  },
  {
    id: "solar",
    name: { kk: "Жасыл энергия: 30% күн панельдері", ru: "Зелёная энергия: 30% солнечных панелей", en: "Green energy: 30% rooftop solar" },
    params: { solarOffset: 30, hour: 13 },
  },
];

export const SOURCES = [
  { label: "OpenStreetMap / Overpass API (buildings, roads, infrastructure)", url: "https://www.openstreetmap.org/copyright" },
  { label: "Kapital.kz – Aral 30 MW solar plant commissioned", url: "https://kapital.kz/kk/economic/156385/aralda-khuaty-30-mvt-kuen-elektr-stanciyasy-iske-khosyldy.html" },
  { label: "Nur.kz – Plenitude starts generation at 30 MW Aral solar", url: "https://www.nur.kz/technologies/business/2463650-plenitude-nachinaet-vyrabotku-elektroenergii-na-solnechnoy-elektrostancii-moshchnostyu-30-mvt-v-kazahstane-postroennoy-bi-industrial/" },
  { label: "24.kz – New CHP in Kyzylorda in 24/7 generation", url: "https://24.kz/ru/news/social/763656-novaya-tets-v-kyzylorde-pereshla-v-rezhim-kruglosutochnoj-generatsii" },
  { label: "Gov.kz (Ministry of Energy) – 240 MW CCGT in Kyzylorda", url: "https://www.gov.kz/memleket/entities/energo/press/news/details/1094903?lang=ru" },
  { label: "24.kz – New Syr Darya bridge construction started", url: "https://24.kz/ru/news/social/793369-novyj-most-cherez-syrdaryu-nachali-stroit-v-kyzylorde" },
  { label: "BES.media – 338 m bridge from Toktybayev street", url: "https://bes.media/news/novyy-most-cherez-syrdaryu-dlinoy-338-metrov-postroyat-v-kyzylorde/" },
];
