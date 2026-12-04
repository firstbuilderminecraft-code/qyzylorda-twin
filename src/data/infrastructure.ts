import type { L10n } from "@/lib/i18n";

export type InfraType =
  | "bridge"
  | "road"
  | "chp"
  | "solar"
  | "substation"
  | "hospital"
  | "school"
  | "kindergarten"
  | "university"
  | "mall"
  | "residential"
  | "water_treatment"
  | "wastewater"
  | "factory"
  | "park";

export interface InfraSpec {
  type: InfraType;
  name: L10n;
  geometry: "point" | "line";
  color: string;
  /** what the object consumes at scale 1 */
  demand: { energyMW: number; waterM3: number; trips: number; residents: number };
  /** what the object adds to the city systems at scale 1 */
  supply: {
    generationMW?: number; // city energy balance (MW at peak)
    gridCapacityMW?: number; // local distribution capacity in its district
    waterCapacityM3?: number; // city water supply capacity per day
    lanes?: number; // road / bridge lanes
    coolingPct?: number; // local cooling-load reduction (parks)
    reusePct?: number; // potable water saved city-wide (reclaimed water)
  };
  sizeLabel: L10n;
  baseSize: number;
}

export const INFRA_CATALOG: InfraSpec[] = [
  {
    type: "bridge", geometry: "line", color: "#22D3EE",
    name: { kk: "Көпір", ru: "Мост", en: "Bridge" },
    demand: { energyMW: 0.05, waterM3: 0, trips: 0, residents: 0 },
    supply: { lanes: 4 },
    sizeLabel: { kk: "жолақ", ru: "полос", en: "lanes" }, baseSize: 4,
  },
  {
    type: "road", geometry: "line", color: "#A5B4FC",
    name: { kk: "Магистраль жол", ru: "Магистральная дорога", en: "Arterial road" },
    demand: { energyMW: 0.02, waterM3: 0, trips: 0, residents: 0 },
    supply: { lanes: 4 },
    sizeLabel: { kk: "жолақ", ru: "полос", en: "lanes" }, baseSize: 4,
  },
  {
    type: "chp", geometry: "point", color: "#F97316",
    name: { kk: "Жылу-электр орталығы (ЖЭО)", ru: "ТЭЦ", en: "Combined heat & power plant" },
    demand: { energyMW: 0, waterM3: 2400, trips: 120, residents: 0 },
    supply: { generationMW: 120, gridCapacityMW: 60 },
    sizeLabel: { kk: "МВт", ru: "МВт", en: "MW" }, baseSize: 120,
  },
  {
    type: "solar", geometry: "point", color: "#FACC15",
    name: { kk: "Күн электр станциясы", ru: "Солнечная электростанция", en: "Solar power plant" },
    demand: { energyMW: 0, waterM3: 10, trips: 10, residents: 0 },
    supply: { generationMW: 20 },
    sizeLabel: { kk: "МВт", ru: "МВт", en: "MWp" }, baseSize: 20,
  },
  {
    type: "substation", geometry: "point", color: "#E879F9",
    name: { kk: "Қосалқы станция 110/10 кВ", ru: "Подстанция 110/10 кВ", en: "Substation 110/10 kV" },
    demand: { energyMW: 0, waterM3: 0, trips: 0, residents: 0 },
    supply: { gridCapacityMW: 40 },
    sizeLabel: { kk: "МВА", ru: "МВА", en: "MVA" }, baseSize: 40,
  },
  {
    type: "hospital", geometry: "point", color: "#F43F5E",
    name: { kk: "Аурухана", ru: "Больница", en: "Hospital" },
    demand: { energyMW: 1.8, waterM3: 260, trips: 420, residents: 0 },
    supply: {},
    sizeLabel: { kk: "төсек", ru: "коек", en: "beds" }, baseSize: 300,
  },
  {
    type: "school", geometry: "point", color: "#38BDF8",
    name: { kk: "Мектеп", ru: "Школа", en: "School" },
    demand: { energyMW: 0.35, waterM3: 45, trips: 360, residents: 0 },
    supply: {},
    sizeLabel: { kk: "оқушы", ru: "учеников", en: "pupils" }, baseSize: 1200,
  },
  {
    type: "kindergarten", geometry: "point", color: "#7DD3FC",
    name: { kk: "Балабақша", ru: "Детский сад", en: "Kindergarten" },
    demand: { energyMW: 0.12, waterM3: 16, trips: 140, residents: 0 },
    supply: {},
    sizeLabel: { kk: "орын", ru: "мест", en: "places" }, baseSize: 320,
  },
  {
    type: "university", geometry: "point", color: "#818CF8",
    name: { kk: "Университет / колледж", ru: "Университет / колледж", en: "University / college" },
    demand: { energyMW: 0.9, waterM3: 120, trips: 650, residents: 0 },
    supply: {},
    sizeLabel: { kk: "студент", ru: "студентов", en: "students" }, baseSize: 4000,
  },
  {
    type: "mall", geometry: "point", color: "#FB923C",
    name: { kk: "Сауда үйі / ТОО", ru: "Торговый центр", en: "Shopping mall" },
    demand: { energyMW: 3.0, waterM3: 220, trips: 1500, residents: 0 },
    supply: {},
    sizeLabel: { kk: "мың м²", ru: "тыс. м²", en: "k m²" }, baseSize: 40,
  },
  {
    type: "residential", geometry: "point", color: "#34D399",
    name: { kk: "Тұрғын үй кешені (ТҮК)", ru: "Жилой комплекс (ЖК)", en: "Residential complex" },
    demand: { energyMW: 0, waterM3: 0, trips: 0, residents: 3000 },
    supply: {},
    sizeLabel: { kk: "тұрғын", ru: "жителей", en: "residents" }, baseSize: 3000,
  },
  {
    type: "water_treatment", geometry: "point", color: "#06B6D4",
    name: { kk: "Су тазарту / су жинау имараты", ru: "Водоочистная станция / водозабор", en: "Water treatment plant" },
    demand: { energyMW: 1.2, waterM3: 0, trips: 40, residents: 0 },
    supply: { waterCapacityM3: 25000 },
    sizeLabel: { kk: "мың м³/тәу", ru: "тыс. м³/сут", en: "k m³/day" }, baseSize: 25,
  },
  {
    type: "wastewater", geometry: "point", color: "#14B8A6",
    name: { kk: "Кәріз тазарту имараты", ru: "Очистные сооружения", en: "Wastewater plant" },
    demand: { energyMW: 1.5, waterM3: 0, trips: 40, residents: 0 },
    supply: { reusePct: 4 },
    sizeLabel: { kk: "мың м³/тәу", ru: "тыс. м³/сут", en: "k m³/day" }, baseSize: 30,
  },
  {
    type: "factory", geometry: "point", color: "#94A3B8",
    name: { kk: "Өнеркәсіп нысаны", ru: "Промышленный объект", en: "Industrial plant" },
    demand: { energyMW: 6, waterM3: 800, trips: 500, residents: 0 },
    supply: {},
    sizeLabel: { kk: "МВт", ru: "МВт", en: "MW" }, baseSize: 6,
  },
  {
    type: "park", geometry: "point", color: "#4ADE80",
    name: { kk: "Саябақ / жасыл аймақ", ru: "Парк / зелёная зона", en: "Park / green zone" },
    demand: { energyMW: 0.05, waterM3: 150, trips: 80, residents: 0 },
    supply: { coolingPct: 2 },
    sizeLabel: { kk: "га", ru: "га", en: "ha" }, baseSize: 10,
  },
];

export const INFRA_BY_TYPE: Record<InfraType, InfraSpec> = Object.fromEntries(
  INFRA_CATALOG.map((s) => [s.type, s]),
) as Record<InfraType, InfraSpec>;

export interface PlacedObject {
  id: string;
  type: InfraType;
  /** point: [lng,lat]; line: [[lng,lat],[lng,lat]] */
  coords: [number, number][];
  /** district the object belongs to (line: both ends) */
  districts: string[];
  /** size relative to baseSize (1 = catalogue default) */
  scale: number;
  /** true for real projects shipped with the model (under construction) */
  planned?: boolean;
  label?: L10n;
}
