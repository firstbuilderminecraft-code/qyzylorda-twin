/**
 * Shared AI-analysis contract + the local rule-based analyst used when Gemini is unavailable.
 * The local analyst parses Kazakh / Russian / English keywords, converts them into simulation
 * adjustments, re-runs the simulation engine and derives risks and recommendations whose
 * impact percentages are computed by counterfactual simulation runs (not hard-coded).
 */
import { DISTRICTS, DISTRICT_BY_ID } from "@/data/kyzylordaData";
import type { Lang } from "./i18n";
import { busiestBridgeId, riskFromStress, simulate, type ScenarioParams, type SimResult } from "./simulationEngine";

export type RiskLevel = "low" | "medium" | "high" | "critical";

export interface SimulationAdjustments {
  targetDistrict?: string;
  populationDelta?: number;
  temperature?: number;
  transportDelta?: number;
  energyDelta?: number;
  waterDelta?: number;
  solarOffset?: number;
  transportOpt?: number;
  closeBusiestBridge?: boolean;
}

export interface Recommendation {
  action: string;
  impactPercent: number;
  metric: string;
}

export interface AnalysisResult {
  source: "gemini" | "local";
  simulationAdjustments: SimulationAdjustments | null;
  riskLevel: RiskLevel;
  summary: string;
  bottlenecks: string[];
  recommendations: Recommendation[];
}

export interface AnalyzeRequest {
  lang: Lang;
  prompt: string;
  params: ScenarioParams;
  /** Microdistrict the user is currently in (browser geolocation), for "near me" requests. */
  userDistrict?: string | null;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Validate + clamp adjustments coming from Gemini or the parser. */
export function sanitizeAdjustments(a: SimulationAdjustments | null | undefined): SimulationAdjustments | null {
  if (!a) return null;
  const out: SimulationAdjustments = {};
  if (a.targetDistrict && (a.targetDistrict === "all" || DISTRICT_BY_ID[a.targetDistrict])) out.targetDistrict = a.targetDistrict;
  if (Number.isFinite(a.populationDelta)) out.populationDelta = Math.round(clamp(a.populationDelta!, 0, 30000));
  if (Number.isFinite(a.temperature)) out.temperature = Math.round(clamp(a.temperature!, -20, 48));
  if (Number.isFinite(a.transportDelta)) out.transportDelta = Math.round(clamp(a.transportDelta!, -40, 80));
  if (Number.isFinite(a.energyDelta)) out.energyDelta = Math.round(clamp(a.energyDelta!, -40, 80));
  if (Number.isFinite(a.waterDelta)) out.waterDelta = Math.round(clamp(a.waterDelta!, -40, 80));
  if (Number.isFinite(a.solarOffset)) out.solarOffset = Math.round(clamp(a.solarOffset!, 0, 40));
  if (Number.isFinite(a.transportOpt)) out.transportOpt = Math.round(clamp(a.transportOpt!, 0, 50));
  if (a.closeBusiestBridge) out.closeBusiestBridge = true;
  return Object.keys(out).length ? out : null;
}

export function applyAdjustments(p: ScenarioParams, a: SimulationAdjustments | null): ScenarioParams {
  if (!a) return p;
  const next: ScenarioParams = { ...p };
  if (a.targetDistrict) next.targetDistrict = a.targetDistrict;
  if (a.populationDelta !== undefined) next.populationDelta = a.populationDelta;
  if (a.temperature !== undefined) next.temperature = a.temperature;
  if (a.transportDelta !== undefined) next.transportDelta = a.transportDelta;
  if (a.energyDelta !== undefined) next.energyDelta = a.energyDelta;
  if (a.waterDelta !== undefined) next.waterDelta = a.waterDelta;
  if (a.solarOffset !== undefined) next.solarOffset = a.solarOffset;
  if (a.transportOpt !== undefined) next.transportOpt = a.transportOpt;
  if (a.closeBusiestBridge) {
    const id = busiestBridgeId();
    if (id && !next.closedBridges.includes(id)) next.closedBridges = [...next.closedBridges, id];
  }
  return next;
}

// ---------- keyword parser ----------
const DISTRICT_ALIASES: Record<string, RegExp> = {
  ortalyk: /орталы|центр|centre|center|downtown/i,
  solzhagalau: /сол\s*жаға|левобереж|лев(ый|ом|ого|ому) берег|left bank/i,
  arai: /(?<![а-яёәөүұқғңһі])ара[йяею]|aray|arai/i,
  shugyla: /шұғыла|шугыл|shugyla/i,
  titov: /титов|titov/i,
  kyzylzharma: /қызылжарма|кызылжарм|kyzylzharma/i,
  merey: /мерей|merey|merei/i,
  akmeshit: /ақмешіт|акмеч|акмешит|akmeshit/i,
  saulet: /сәулет|саулет|saulet/i,
  sayakhat: /саяхат|sayakhat/i,
  koktobe: /көктөбе|коктобе|koktobe/i,
  tasboget: /тасбөгет|тасбогет|tasboget/i,
  belkol: /белкөл|белкол|belkol/i,
  nauryz: /наурыз|nauryz/i,
  syrdariya: /сырдария микро|syrdariya district/i,
  makhambetov: /махамбетов|makhambetov/i,
  karauyltobe: /қарауылтөбе|караултобе/i,
  dosan: /досан|dosan/i,
};

// ---------- spoken input ----------
/** Number words in Kazakh / Russian / English (voice input often spells numbers out). */
const NUM_WORDS: Record<string, number> = {
  // kk
  бір: 1, екі: 2, үш: 3, төрт: 4, бес: 5, алты: 6, жеті: 7, сегіз: 8, тоғыз: 9, он: 10, жиырма: 20, отыз: 30, қырық: 40, елу: 50, алпыс: 60, жетпіс: 70, сексен: 80, тоқсан: 90,
  // ru
  один: 1, одна: 1, два: 2, две: 2, три: 3, четыре: 4, пять: 5, шесть: 6, семь: 7, восемь: 8, девять: 9, десять: 10, одиннадцать: 11, двенадцать: 12, тринадцать: 13,
  четырнадцать: 14, пятнадцать: 15, шестнадцать: 16, семнадцать: 17, восемнадцать: 18, девятнадцать: 19, двадцать: 20, тридцать: 30, сорок: 40, пятьдесят: 50,
  шестьдесят: 60, семьдесят: 70, восемьдесят: 80, девяносто: 90, сто: 100, двести: 200, триста: 300, четыреста: 400, пятьсот: 500, шестьсот: 600, семьсот: 700, восемьсот: 800, девятьсот: 900,
  // ru oblique cases («до сорока пяти градусов», «около двадцати тысяч»)
  одного: 1, одной: 1, двух: 2, трёх: 3, трех: 3, четырёх: 4, четырех: 4, пяти: 5, шести: 6, семи: 7, восьми: 8, девяти: 9, десяти: 10, одиннадцати: 11, двенадцати: 12,
  тринадцати: 13, четырнадцати: 14, пятнадцати: 15, шестнадцати: 16, семнадцати: 17, восемнадцати: 18, девятнадцати: 19, двадцати: 20, тридцати: 30, сорока: 40,
  пятидесяти: 50, шестидесяти: 60, семидесяти: 70, восьмидесяти: 80, девяноста: 90, ста: 100, двухсот: 200, трёхсот: 300, трехсот: 300, пятисот: 500,
  // en
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const HUNDRED = /^(жүз|hundred)$/;
const THOUSAND = /^(мың\w*|тысяч\w*|тыщ\w*|thousands?|k)$/;

/**
 * Turns spelled-out numbers into digits: «он мың тұрғын» → «10000 тұрғын», «плюс сорок пять градусов» → «+45 градусов»,
 * «15 тысяч» → «15000», «минус 20» → «-20». Only used for extracting numbers, the original text is kept for keywords.
 */
export function spokenNumbers(text: string): string {
  const words = text
    .replace(/(\d)\s+(?=\d{3}\b)/g, "$1") // "10 000" → "10000"
    .split(/\s+/);
  const out: string[] = [];
  let total = 0, cur = 0, inNum = false;
  const flush = () => {
    if (inNum) out.push(String(total + cur));
    total = 0; cur = 0; inNum = false;
  };
  for (const raw of words) {
    const w = raw.replace(/[.,!?;:«»"()]+$/g, "");
    const digits = /^\d+(?:[.,]\d+)?$/.test(w) ? parseFloat(w.replace(",", ".")) : NaN;
    if (Number.isFinite(digits)) { if (inNum && cur) flush(); cur += digits; inNum = true; }
    else if (NUM_WORDS[w] !== undefined) { cur += NUM_WORDS[w]; inNum = true; }
    else if (inNum && HUNDRED.test(w)) cur = (cur || 1) * 100;
    else if (HUNDRED.test(w)) { cur = 100; inNum = true; }
    else if (inNum && THOUSAND.test(w)) { total += (cur || 1) * 1000; cur = 0; }
    else if (/^(тысяча|мың)$/.test(w)) { total += 1000; inNum = true; }
    else { flush(); out.push(raw); continue; }
    if (raw !== w) flush(); // punctuation ends a number
  }
  flush();
  return out.join(" ").replace(/(?:минус|minus)\s+(?=\d)/g, "-").replace(/(?:плюс|plus)\s+(?=\d)/g, "+");
}

/** "near me / here / my district" in any of the three languages. */
export const NEAR_ME = /менің (аудан|үй|көше)|біздің (аудан|көше)|жанымда|қасымда|осында|мен тұрған|у меня|рядом со мной|возле меня|мой район|моём районе|моем районе|здесь|тут|near me|my (district|area|street|neighbou?rhood)|around me|\bhere\b/i;

export function parsePrompt(text: string, userDistrict?: string | null): SimulationAdjustments | null {
  const s = spokenNumbers(text.toLowerCase());
  const a: SimulationAdjustments = {};
  // "сауда орталығы" / "торговый центр" / "shopping centre" are malls, not the City Centre district
  const forDistricts = s.replace(/(сауда|ойын-сауық|бизнес|дата|медицина\w*|спорт\w*)[\s-]*орталы\w*|(торгов\w*|бизнес|дата|медицинск\w*|спортивн\w*)[\s-]*центр\w*|(shopping|business|data|medical|sports?)\s+cent\w*/g, " ");
  const ids = Object.keys(DISTRICT_ALIASES).sort((x, y) => (x === "ortalyk" ? 1 : 0) - (y === "ortalyk" ? 1 : 0));
  for (const id of ids) {
    if (DISTRICT_BY_ID[id] && DISTRICT_ALIASES[id].test(forDistricts)) { a.targetDistrict = id; break; }
  }
  if (!a.targetDistrict && userDistrict && DISTRICT_BY_ID[userDistrict] && NEAR_ME.test(s)) a.targetDistrict = userDistrict;
  const num = (re: RegExp) => {
    const m = s.match(re);
    return m ? parseFloat(m[1].replace(/[\s ,]/g, "")) : NaN;
  };
  const temp = num(/([+-]?\d{1,2})\s*(?:°|градус|gradus|c\b|с\b)/i);
  if (Number.isFinite(temp)) a.temperature = temp;
  if (/аптап|ыстық|жара|зной|heat|hot/.test(s) && a.temperature === undefined) a.temperature = 44;
  if (/аяз|мороз|суық|холод|cold|frost/.test(s) && a.temperature === undefined) a.temperature = -18;

  const people = num(/(\d[\d\s ,]{2,})\s*(?:тұрғын|адам|жител|человек|residents|people)/i);
  if (Number.isFinite(people)) a.populationDelta = people;
  else if (/тұрғын үй|тк\b|жк\b|жилой|жилья|многоэтаж|көпқабатты|housing|apartment|residential/.test(s)) a.populationDelta = 8000;

  let t = 0, e = 0, w = 0;
  if (/сауда|трц|трк|тц\b|торгов\S* (центр|комплекс)|молл|mall|shopping|базар|рынок|market/.test(s)) { t += 18; e += 6; w += 3; }
  if (/зауыт|завод|фабрик|өнеркәсіп|промышл|factory|plant|industrial/.test(s) && !/күн|солн|solar/.test(s)) { t += 8; e += 14; w += 12; }
  if (/мектеп|школ|school|балабақша|детсад|kindergarten/.test(s)) { t += 7; e += 2; w += 2; }
  if (/аурухана|больниц|hospital|клиник|clinic/.test(s)) { t += 6; e += 5; w += 6; }
  if (/стадион|арена|stadium|arena|концерт|concert|той\b|фестив/.test(s)) { t += 22; e += 3; }
  if (/университет|university|колледж|college/.test(s)) { t += 9; e += 3; w += 2; }
  if (/дата.?орталы|дата.?центр|data.?cent|майнинг|mining/.test(s)) { e += 25; w += 6; }
  if (/су.?тапшы|дефицит воды|water shortage|құрғақшы|засух|drought/.test(s)) { w += 20; }
  if (t) a.transportDelta = t;
  if (e) a.energyDelta = e;
  if (w) a.waterDelta = w;
  if (/күн панел|күн станц|солнеч|solar|жасыл энерг|зелён|green energy/.test(s)) a.solarOffset = 30;
  if (/автобус|bus|brt|қоғамдық көлік|общественн|public transport|метро|трамва|lrt/.test(s)) a.transportOpt = 30;
  if (/(көпір|мост|bridge)/.test(s) && /(жаб|жөнде|закры|ремонт|close|repair|shut)/.test(s)) a.closeBusiestBridge = true;
  return sanitizeAdjustments(a);
}

// ---------- local analyst ----------
const L = (lang: Lang, kk: string, ru: string, en: string) => (lang === "kk" ? kk : lang === "ru" ? ru : en);
const dname = (id: string, lang: Lang) => DISTRICT_BY_ID[id]?.name[lang] ?? id;
const pct = (a: number, b: number) => (b === 0 ? 0 : Math.round(((a - b) / b) * 1000) / 10);

export function localAnalyze(req: AnalyzeRequest): AnalysisResult {
  const { lang } = req;
  const adjustments = req.prompt.trim() ? parsePrompt(req.prompt, req.userDistrict) : null;
  const params = applyAdjustments(req.params, adjustments);
  const base = simulate({ ...req.params, populationDelta: 0, temperature: 30, solarOffset: 0, transportOpt: 0, closedBridges: [], energyDelta: 0, waterDelta: 0, transportDelta: 0, objects: [] });
  const sim = simulate(params);
  const ranked = rankDistricts(sim);
  const top = ranked[0];
  const riskLevel = worstRisk(sim);

  const bottlenecks: string[] = [];
  for (const r of ranked.slice(0, 2)) {
    const d = sim.districts[r.id];
    const dominant = r.dominant;
    if (dominant === "transport")
      bottlenecks.push(L(lang,
        `${dname(r.id, lang)}: кептеліс ${d.transport.congestion.toFixed(0)}%, орташа жылдамдық ${d.transport.speed.toFixed(0)} км/сағ`,
        `${dname(r.id, lang)}: загруженность дорог ${d.transport.congestion.toFixed(0)}%, средняя скорость ${d.transport.speed.toFixed(0)} км/ч`,
        `${dname(r.id, lang)}: road congestion ${d.transport.congestion.toFixed(0)}%, average speed ${d.transport.speed.toFixed(0)} km/h`));
    else if (dominant === "energy")
      bottlenecks.push(L(lang,
        `${dname(r.id, lang)}: қосалқы станциялар ${d.energy.utilization.toFixed(0)}% жүктелген (${d.energy.loadMW.toFixed(1)} МВт), шың тәуекелі ${d.energy.peakRisk.toFixed(0)}%`,
        `${dname(r.id, lang)}: подстанции загружены на ${d.energy.utilization.toFixed(0)}% (${d.energy.loadMW.toFixed(1)} МВт), риск пика ${d.energy.peakRisk.toFixed(0)}%`,
        `${dname(r.id, lang)}: substations at ${d.energy.utilization.toFixed(0)}% (${d.energy.loadMW.toFixed(1)} MW), peak risk ${d.energy.peakRisk.toFixed(0)}%`));
    else
      bottlenecks.push(L(lang,
        `${dname(r.id, lang)}: су құбыры қысымы ${d.water.pressure.toFixed(0)}%-ға дейін төмендейді`,
        `${dname(r.id, lang)}: давление в водопроводе падает до ${d.water.pressure.toFixed(0)}%`,
        `${dname(r.id, lang)}: water pressure drops to ${d.water.pressure.toFixed(0)}%`));
  }
  const busiest = [...sim.bridges].filter((b) => !b.closed).sort((a, b) => b.load - a.load)[0];
  if (busiest && busiest.load > 50)
    bottlenecks.push(L(lang,
      `Сырдария көпірі${busiest.name ? ` (${busiest.name})` : ""}: жүктеме ${busiest.load.toFixed(0)}% — сол жағалау мен орталық арасындағы тар орын`,
      `Мост через Сырдарью${busiest.name ? ` (${busiest.name})` : ""}: загрузка ${busiest.load.toFixed(0)}% — узкое место между Левым берегом и центром`,
      `Syr Darya bridge${busiest.name ? ` (${busiest.name})` : ""}: ${busiest.load.toFixed(0)}% loaded — the Left Bank ↔ centre choke point`));
  else if (sim.city.waterReserve < 15)
    bottlenecks.push(L(lang, `Қалалық су резерві ${sim.city.waterReserve.toFixed(0)}%-ға дейін азаяды`, `Городской резерв воды снижается до ${sim.city.waterReserve.toFixed(0)}%`, `City water reserve falls to ${sim.city.waterReserve.toFixed(0)}%`));
  else
    bottlenecks.push(L(lang,
      `Энергия балансы: ҰЭЖ-ден импорт ${Math.max(0, sim.city.balance.importMW).toFixed(0)} МВт`,
      `Энергобаланс: импорт из ЕЭС ${Math.max(0, sim.city.balance.importMW).toFixed(0)} МВт`,
      `Energy balance: ${Math.max(0, sim.city.balance.importMW).toFixed(0)} MW imported from the national grid`));

  // counterfactual recommendations
  const recs: Recommendation[] = [];
  const target = params.targetDistrict !== "all" ? params.targetDistrict : top.id;
  {
    const alt = simulate({ ...params, transportOpt: Math.min(50, params.transportOpt + 25) });
    recs.push({
      action: L(lang,
        `${dname(target, lang)} бағытында BRT/жедел автобус желісін іске қосу және бағдаршамдарды бейімдеу`,
        `Запустить BRT/скоростные автобусы в направлении ${dname(target, lang)} и адаптивные светофоры`,
        `Launch BRT / express buses towards ${dname(target, lang)} with adaptive signals`),
      impactPercent: pct(alt.city.congestion, sim.city.congestion),
      metric: L(lang, "кептеліс", "загруженность", "congestion"),
    });
  }
  {
    const alt = simulate({ ...params, solarOffset: Math.min(40, params.solarOffset + 20), objects: [...params.objects, { id: "cf-sub", type: "substation", coords: [DISTRICT_BY_ID[target].center], districts: [target], scale: 1 }] });
    recs.push({
      action: L(lang,
        `${dname(target, lang)} ауданында 110/10 кВ қосалқы станция салу + шатырлық күн панельдерін 20%-ға арттыру`,
        `Построить подстанцию 110/10 кВ в районе ${dname(target, lang)} и добавить 20% крышных солнечных панелей`,
        `Build a 110/10 kV substation in ${dname(target, lang)} and add 20% rooftop solar`),
      impactPercent: pct(alt.districts[target].energy.utilization, sim.districts[target].energy.utilization),
      metric: L(lang, "қосалқы станция жүктемесі", "загрузка подстанций", "substation load"),
    });
  }
  {
    const crossesRiver = DISTRICT_BY_ID[target]?.bank === "left" || (busiest && busiest.load > 80);
    if (crossesRiver) {
      const alt = simulate({ ...params, includeConstruction: true });
      recs.push({
        action: L(lang,
          "Тоқтыбаев көшесінен салынып жатқан жаңа көпірді (340 м) жеделдету және сол жағалауға жұмыс орындарын көшіру",
          "Ускорить строительство нового моста с ул. Токтыбаева (340 м) и развивать рабочие места на Левом берегу",
          "Fast-track the new 340 m bridge from Toktybayev St. and create jobs on the Left Bank"),
        impactPercent: pct(alt.bridges.filter((b) => !b.closed).reduce((m, b) => Math.max(m, b.load), 0), busiest?.load ?? 1),
        metric: L(lang, "ең жүктелген көпір", "самый загруженный мост", "busiest bridge"),
      });
    } else {
      const alt = simulate({ ...params, objects: [...params.objects, { id: "cf-water", type: "water_treatment", coords: [DISTRICT_BY_ID[target].center], districts: [target], scale: 1 }] });
      recs.push({
        action: L(lang,
          "Жаңа су жинау/тазарту имаратын (25 мың м³/тәу) салу және суаруға тазартылған суды пайдалану",
          "Построить новый водозабор/водоочистную станцию (25 тыс. м³/сут) и использовать очищенную воду для полива",
          "Add a 25k m³/day water treatment plant and use reclaimed water for irrigation"),
        impactPercent: pct(100 - alt.city.waterReserve, 100 - sim.city.waterReserve),
        metric: L(lang, "су жүйесі жүктемесі", "нагрузка водосистемы", "water system load"),
      });
    }
  }

  const dStress = pct(sim.city.stress, base.city.stress);
  const summary = L(lang,
    `Сценарий бойынша қала жүктемесі ${sim.city.stress.toFixed(0)}% (${dStress >= 0 ? "+" : ""}${dStress}% бастапқыға қарағанда). Ең осал аймақ — ${dname(top.id, lang)}. Электр сұранысы ${sim.city.energyMW.toFixed(0)} МВт, су тұтыну ${Math.round(sim.city.waterM3 / 1000)} мың м³/тәу, ${sim.city.population.toLocaleString("ru-RU")} тұрғын ескерілді.`,
    `По сценарию нагрузка города ${sim.city.stress.toFixed(0)}% (${dStress >= 0 ? "+" : ""}${dStress}% к базовому). Самая уязвимая зона — ${dname(top.id, lang)}. Электроспрос ${sim.city.energyMW.toFixed(0)} МВт, водопотребление ${Math.round(sim.city.waterM3 / 1000)} тыс. м³/сут, учтено ${sim.city.population.toLocaleString("ru-RU")} жителей.`,
    `Under this scenario the city stress index is ${sim.city.stress.toFixed(0)}% (${dStress >= 0 ? "+" : ""}${dStress}% vs baseline). The most exposed area is ${dname(top.id, lang)}. Power demand ${sim.city.energyMW.toFixed(0)} MW, water ${Math.round(sim.city.waterM3 / 1000)}k m³/day for ${Math.round(sim.city.population).toLocaleString("en-US")} residents.`);

  return { source: "local", simulationAdjustments: adjustments, riskLevel, summary, bottlenecks: bottlenecks.slice(0, 3), recommendations: recs };
}

export function rankDistricts(sim: SimResult) {
  return DISTRICTS.map((d) => {
    const r = sim.districts[d.id];
    const parts = { transport: r.transport.congestion, energy: r.energy.utilization, water: r.water.stress };
    const dominant = (Object.entries(parts).sort((a, b) => b[1] - a[1])[0][0]) as "transport" | "energy" | "water";
    return { id: d.id, stress: r.stress, dominant, weight: r.stress * Math.sqrt(Math.max(r.population, 1)) };
  }).sort((a, b) => b.weight - a.weight);
}

export function worstRisk(sim: SimResult): RiskLevel {
  const ranked = rankDistricts(sim);
  const topStress = sim.districts[ranked[0].id].stress;
  const maxBridge = sim.bridges.reduce((m, b) => Math.max(m, b.load), 0);
  const v = Math.max(sim.city.stress, topStress * 0.85, maxBridge * 0.8);
  return riskFromStress(v);
}

/** Compact metrics snapshot for the LLM prompt. */
export function metricsSnapshot(sim: SimResult, lang: Lang) {
  return {
    city: {
      population: Math.round(sim.city.population),
      stressIndex: +sim.city.stress.toFixed(1),
      congestionPct: +sim.city.congestion.toFixed(1),
      waterM3Day: Math.round(sim.city.waterM3),
      waterReservePct: +sim.city.waterReserve.toFixed(1),
      powerDemandMW: +sim.city.energyMW.toFixed(1),
      importFromGridMW: +sim.city.balance.importMW.toFixed(1),
      aralSolarToCityMW: +sim.city.balance.aralToCityMW.toFixed(1),
    },
    bridges: sim.bridges.map((b) => ({ id: b.id, name: b.name, loadPct: +b.load.toFixed(0), closed: b.closed, planned: b.planned })),
    districts: rankDistricts(sim).map(({ id }) => {
      const r = sim.districts[id];
      return {
        id, name: DISTRICT_BY_ID[id].name[lang], bank: DISTRICT_BY_ID[id].bank,
        population: Math.round(r.population), stress: +r.stress.toFixed(0),
        congestion: +r.transport.congestion.toFixed(0), energyUtil: +r.energy.utilization.toFixed(0), waterPressure: +r.water.pressure.toFixed(0),
      };
    }),
  };
}
