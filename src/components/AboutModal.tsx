"use client";

import { Bot, Boxes, Wrench, X } from "lucide-react";
import { CITY, SOURCES } from "@/data/kyzylordaData";
import { fmt, t, type Lang } from "@/lib/i18n";

const TXT = {
  title: { kk: "Qyzylorda Twin — жоба туралы", ru: "Qyzylorda Twin — о проекте", en: "Qyzylorda Twin — about" },
  libs: { kk: "Дайын кітапханалар мен ашық құралдар", ru: "Готовые библиотеки и открытые инструменты", en: "Ready-made libraries & open tools" },
  ai: { kk: "AI рөлі", ru: "Роль AI", en: "Role of AI" },
  team: { kk: "Команданың өз жұмысы", ru: "Собственная работа команды", en: "Team's custom work" },
};

export default function AboutModal({ lang, open, onClose }: { lang: Lang; open: boolean; onClose: () => void }) {
  if (!open) return null;
  const n = CITY.totals;
  const libs = [
    "Next.js (App Router) · React · TypeScript · Tailwind CSS",
    "MapLibre GL JS — 3D fill-extrusion",
    "OpenFreeMap vector tiles (© OpenStreetMap) with a custom dark style — no API key",
    "OpenStreetMap + Overpass API — buildings, roads, bridges, infrastructure, construction sites",
    "Recharts · Lucide React",
    "Google Gemini API (gemini-2.5-flash, @google/generative-ai)",
  ];
  const ai = {
    kk: ["Табиғи тілдегі сценарийді (ҚАЗ/РУС/ENG) симуляция параметрлеріне айналдыру — карта автоматты түрде жаңарады", "Тәуекел деңгейін болжау және тар орындарды анықтау", "Әсер пайызы көрсетілген нақты қала жоспарлау ұсыныстары", "Gemini қолжетімсіз болса — жергілікті ереже негізіндегі талдаушы: ұсыныстардың әсері қарсы-фактілік симуляциямен есептеледі"],
    ru: ["Перевод сценария на естественном языке (ҚАЗ/РУС/ENG) в параметры симуляции — карта обновляется автоматически", "Прогноз уровня риска и поиск узких мест", "Практические градостроительные рекомендации с оценкой эффекта в %", "Если Gemini недоступен — локальный аналитик на правилах: эффект рекомендаций считается контрфактическими прогонами симуляции"],
    en: ["Turns a natural-language scenario (KZ/RU/EN) into simulation parameters — the map updates automatically", "Risk-level forecasting and bottleneck detection", "Actionable urban-planning recommendations with estimated impact %", "If Gemini is unavailable, a local rule-based analyst takes over; recommendation impacts come from counterfactual simulation runs"],
  };
  const team = {
    kk: [
      `OSM деректерінен Қызылорданың барлық ${fmt(n.buildings, lang)} ғимаратының 3D моделі: түрі, қабаттылығы, биіктігі, ауданы`,
      `${CITY.districts.length} шағын аудан: атаулары мен орталықтары OSM мекенжай тегтерінен (Арай-18 көшесі, Шұғыла м/а, Тасбөгет…) есептелген, шекаралар — Сырдарияның екі жағалауы бойынша ғимараттар кластері`,
      "Көп қабатты симуляция қозғалтқышы: көлік (көпірлер арқылы маршруттау, BPR жылдамдығы), су (қысым, резерв), энергия (фидерлер ауысуы, қала энергобалансы), көршілерге әсер",
      "Жаңа инфрақұрылым редакторы (15 түр: көпір, жол, ЖЭО, КЭС, мектеп, аурухана, тазарту имараты…) және салынып жатқан нысандар",
      "Арал КЭС-тің қалаға нақты әсерін модельдеу: облыстық желі арқылы импортты азайтады, қалалық қосалқы станцияларды емес",
    ],
    ru: [
      `3D-модель всех ${fmt(n.buildings, lang)} зданий Кызылорды из OSM: тип, этажность, высота, площадь`,
      `${CITY.districts.length} микрорайонов: названия и центры вычислены из адресных тегов OSM (ул. Арай-18, мкр Шугыла, Тасбогет…), границы — кластеры зданий отдельно по каждому берегу Сырдарьи`,
      "Многослойный движок симуляции: транспорт (маршрутизация по мостам, скорость по BPR), вода (давление, резерв), энергия (переток по фидерам, энергобаланс города), эффект перетока на соседей",
      "Редактор новой инфраструктуры (15 типов: мост, дорога, ТЭЦ, СЭС, школа, больница, очистные…) и учёт строящихся объектов",
      "Моделирование реального влияния Аральской СЭС: снижает импорт через областную сеть, но не разгружает городские подстанции",
    ],
    en: [
      `3D model of all ${fmt(n.buildings, lang)} Kyzylorda buildings from OSM: type, levels, height, footprint`,
      `${CITY.districts.length} microdistricts: names and centres derived from OSM address tags (Aray-18 St., Shugyla md., Tasboget…); outlines are building clusters computed separately on each Syr Darya bank`,
      "Multi-layer simulation engine: transport (bridge routing, BPR speeds), water (pressure, reserve), energy (feeder spillover, city energy balance), neighbour spillover",
      "New-infrastructure editor (15 types: bridge, road, CHP, solar, school, hospital, treatment plant…) plus buildings under construction",
      "Realistic Aral solar modelling: it reduces the city's import via the regional grid, not the load on city substations",
    ],
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="glass max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-2xl p-5" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-white">{TXT.title[lang]}</h2>
          <button onClick={onClose} className="btn-icon rounded-lg p-1.5" aria-label={t("close", lang)}>
            <X size={16} />
          </button>
        </div>
        <Section icon={<Boxes size={14} />} color="text-sky-300" title={`1. ${TXT.libs[lang]}`} items={libs} />
        <Section icon={<Bot size={14} />} color="text-violet-300" title={`2. ${TXT.ai[lang]}`} items={ai[lang]} />
        <Section icon={<Wrench size={14} />} color="text-emerald-300" title={`3. ${TXT.team[lang]}`} items={team[lang]} />
        <div className="mt-4 border-t border-white/10 pt-3">
          <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{t("sources", lang)}</h3>
          <ul className="space-y-1 text-[11px]">
            {SOURCES.map((s) => (
              <li key={s.url}>
                <a href={s.url} target="_blank" rel="noreferrer" className="text-cyan-300 hover:underline">{s.label}</a>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[10px] text-slate-500">
            OSM extract: {CITY.generatedAt}. {lang === "kk" ? "Жүктеме коэффициенттері — калибрленген модельдік бағалаулар, ресми өлшемдер емес." : lang === "ru" ? "Коэффициенты нагрузки — откалиброванные модельные оценки, а не официальные замеры." : "Load coefficients are calibrated model estimates, not official measurements."}
          </p>
        </div>
      </div>
    </div>
  );
}

function Section({ icon, color, title, items }: { icon: React.ReactNode; color: string; title: string; items: string[] }) {
  return (
    <div className="mb-4">
      <h3 className={`mb-2 flex items-center gap-2 text-sm font-semibold ${color}`}>{icon}{title}</h3>
      <ul className="space-y-1.5 pl-1 text-xs text-slate-300">
        {items.map((i) => (
          <li key={i} className="flex gap-2"><span className="text-slate-500">•</span><span>{i}</span></li>
        ))}
      </ul>
    </div>
  );
}
