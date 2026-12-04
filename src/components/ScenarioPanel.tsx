"use client";

import { Construction, Flame, RotateCcw, SlidersHorizontal, Sun, Waves, Zap } from "lucide-react";
import { CITY, DISTRICT_BY_ID, DISTRICTS, ENERGY, PRESETS } from "@/data/kyzylordaData";
import { busiestBridgeId, type ScenarioParams, type SimResult } from "@/lib/simulationEngine";
import { fmt, t, type Lang } from "@/lib/i18n";
import { Panel, Slider, Toggle } from "./ui";

interface Props {
  lang: Lang;
  params: ScenarioParams;
  sim: SimResult;
  onChange: (p: Partial<ScenarioParams>) => void;
  onReset: () => void;
  onPreset: (p: Partial<ScenarioParams>) => void;
}

export default function ScenarioPanel({ lang, params, sim, onChange, onReset, onPreset }: Props) {
  const applyPreset = (p: Partial<ScenarioParams>) => {
    const next = { ...p };
    if (next.closedBridges?.includes("__busiest__")) next.closedBridges = [busiestBridgeId()];
    onPreset(next);
  };
  const toggleBridge = (id: string) =>
    onChange({ closedBridges: params.closedBridges.includes(id) ? params.closedBridges.filter((b) => b !== id) : [...params.closedBridges, id] });

  const bal = sim.city.balance;
  const totals = CITY.totals;

  return (
    <div className="space-y-3">
      <Panel title={t("presets", lang)} icon={<Flame size={13} />}>
        <div className="grid grid-cols-1 gap-2">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              onClick={() => applyPreset(p.params)}
              className="btn group rounded-xl px-3 py-2 text-left text-xs font-medium"
            >
              {p.name[lang]}
            </button>
          ))}
        </div>
      </Panel>

      <Panel
        title={t("scenario", lang)}
        icon={<SlidersHorizontal size={13} />}
        right={
          <button onClick={onReset} className="btn flex items-center gap-1 rounded-lg px-2 py-1 text-[11px]" title={t("reset", lang)}>
            <RotateCcw size={12} /> {t("reset", lang)}
          </button>
        }
      >
        <div className="space-y-4">
          <label className="block text-xs">
            <span className="mb-1.5 block text-slate-300">{t("targetDistrict", lang)}</span>
            <select
              value={params.targetDistrict}
              onChange={(e) => onChange({ targetDistrict: e.target.value })}
              className="w-full rounded-xl border border-white/10 bg-slate-900/80 px-3 py-2 text-sm text-slate-100 outline-none focus:border-cyan-400/60"
            >
              <option value="all">{t("allCity", lang)}</option>
              {[...DISTRICTS].sort((a, b) => a.name[lang].localeCompare(b.name[lang])).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name[lang]} {d.bank === "left" ? "· ⟂" : ""}
                </option>
              ))}
            </select>
          </label>
          <Slider label={t("population", lang)} value={params.populationDelta} min={0} max={30000} step={500} onChange={(v) => onChange({ populationDelta: v })} display={`+${fmt(params.populationDelta, lang)}`} accent="#10B981" />
          <Slider label={t("temperature", lang)} value={params.temperature} min={-20} max={48} onChange={(v) => onChange({ temperature: v })} display={`${params.temperature > 0 ? "+" : ""}${params.temperature}°C`} accent={params.temperature >= 38 ? "#EF4444" : params.temperature <= 0 ? "#60A5FA" : "#F59E0B"} />
          <Slider label={t("solar", lang)} value={params.solarOffset} min={0} max={40} onChange={(v) => onChange({ solarOffset: v })} display={`${params.solarOffset}%`} accent="#FACC15" />
          <Slider label={t("transportOpt", lang)} value={params.transportOpt} min={0} max={50} onChange={(v) => onChange({ transportOpt: v })} display={`${params.transportOpt}%`} accent="#06B6D4" />
          <Slider label={t("timeOfDay", lang)} value={params.hour} min={0} max={23} onChange={(v) => onChange({ hour: v })} display={`${String(params.hour).padStart(2, "0")}:00`} accent="#A78BFA" />
          {(params.energyDelta !== 0 || params.waterDelta !== 0 || params.transportDelta !== 0) && (
            <div className="rounded-xl border border-violet-400/20 bg-violet-500/10 px-3 py-2 text-[11px] text-violet-200">
              AI: {t("layerTransport", lang)} {params.transportDelta > 0 ? "+" : ""}{params.transportDelta}% · {t("layerEnergy", lang)} {params.energyDelta > 0 ? "+" : ""}{params.energyDelta}% · {t("layerWater", lang)} {params.waterDelta > 0 ? "+" : ""}{params.waterDelta}%
            </div>
          )}
        </div>
      </Panel>

      <Panel title={t("bridges", lang)} icon={<Waves size={13} />}>
        <ul className="space-y-1.5">
          {sim.bridges.map((b) => {
            const isCity = CITY.bridges.some((x) => x.id === b.id);
            return (
              <li key={b.id} className="flex items-center gap-2 text-xs">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: b.closed ? "#64748B" : b.load > 90 ? "#EF4444" : b.load > 70 ? "#F59E0B" : "#10B981" }} />
                <span className="min-w-0 flex-1 truncate text-slate-200" title={b.name ?? b.id}>
                  {b.planned ? (lang === "kk" ? "Жаңа көпір (Тоқтыбаев к.)" : lang === "ru" ? "Новый мост (ул. Токтыбаева)" : "New bridge (Toktybayev St.)") : b.name ?? `${b.id.startsWith("obj-") ? "+ " : ""}${b.heads.map((h) => DISTRICT_BY_ID[h]?.name[lang] ?? h).join(" ↔ ")}`}
                  {b.planned && <span className="ml-1 text-[10px] text-violet-300">({t("approxLocation", lang)})</span>}
                </span>
                <span className="w-11 text-right font-mono text-slate-300">{b.closed ? "—" : `${b.load.toFixed(0)}%`}</span>
                {isCity && (
                  <button onClick={() => toggleBridge(b.id)} className={`btn rounded-md px-2 py-0.5 text-[10px] font-semibold ${b.closed ? "is-active" : ""}`}>
                    {b.closed ? t("closed", lang) : t("open", lang)}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </Panel>

      <Panel title={t("underConstruction", lang)} icon={<Construction size={13} />}>
        <p className="mb-2 text-[11px] leading-relaxed text-slate-400">
          OSM: {fmt(totals.constructionBuildings, lang)} {lang === "kk" ? "ғимарат салынуда" : lang === "ru" ? "зданий строится" : "buildings under construction"} · ≈{fmt(totals.constructionResidents, lang)} {t("residents", lang)}
          {CITY.plannedBridge ? ` · ${lang === "kk" ? "Тоқтыбаев көшесінен жаңа көпір (340 м)" : lang === "ru" ? "новый мост с ул. Токтыбаева (340 м)" : "new 340 m bridge from Toktybayev St."}` : ""}
        </p>
        <Toggle checked={params.includeConstruction} onChange={(v) => onChange({ includeConstruction: v })} label={t("includeConstruction", lang)} />
        <Toggle
          checked={params.newChpOnline}
          onChange={(v) => onChange({ newChpOnline: v })}
          label={t("newChp", lang)}
          hint={lang === "kk" ? "AKSA Energy, 240 МВт / 277 Гкал/сағ, 2026 ж. тәулік бойы генерация" : lang === "ru" ? "AKSA Energy, 240 МВт / 277 Гкал/ч, круглосуточная генерация с 2026 г." : "AKSA Energy, 240 MW / 277 Gcal/h, 24/7 generation since 2026"}
        />
      </Panel>

      <Panel title={t("energySupply", lang)} icon={<Zap size={13} />}>
        <div className="space-y-1.5 text-xs">
          <Row label={t("demand", lang)} value={`${fmt(bal.demandMW, lang, 0)} МВт`} strong />
          <Row label={lang === "en" ? "New CHP (240 MW)" : lang === "ru" ? "Новая ТЭЦ (240 МВт)" : "Жаңа ЖЭО (240 МВт)"} value={`${fmt(bal.newChpMW, lang, 0)} МВт`} />
          <Row label={lang === "en" ? "Legacy CHP-6 (est.)" : lang === "ru" ? "Старая ТЭЦ-6 (оценка)" : "Ескі ЖЭО-6 (бағалау)"} value={`${fmt(bal.legacyChpMW, lang, 0)} МВт`} />
          {bal.objectsGenMW > 0 && <Row label={t("localGen", lang) + " (+)"} value={`${fmt(bal.objectsGenMW, lang, 1)} МВт`} />}
          {bal.rooftopMW > 0 && <Row label={t("solar", lang)} value={`−${fmt(bal.rooftopMW, lang, 1)} МВт`} />}
          <Row label={t("importGrid", lang)} value={bal.importMW >= 0 ? `${fmt(bal.importMW, lang, 0)} МВт` : `${lang === "en" ? "export" : lang === "ru" ? "экспорт" : "экспорт"} ${fmt(-bal.importMW, lang, 0)} МВт`} />
        </div>
        <div className="mt-3 rounded-xl border border-yellow-400/20 bg-yellow-400/[0.06] p-3">
          <Toggle checked={params.aralOnline} onChange={(v) => onChange({ aralOnline: v })} label={t("aralSes", lang)} />
          <div className="mt-1 flex items-center gap-2 px-2 text-[11px] text-yellow-100/90">
            <Sun size={12} /> {fmt(bal.aralMW, lang, 1)} МВт → {t("regionalOnly", lang)} ({fmt(bal.aralToCityMW, lang, 1)} МВт)
          </div>
          <p className="mt-2 px-2 text-[11px] leading-relaxed text-slate-300">
            {lang === "kk"
              ? `Арал КЭС (Plenitude/BI Group, 2 желтоқсан 2026 іске қосылды, ${ENERGY.aral.annualGWh} ГВт·сағ/жыл) Қызылордадан ~${ENERGY.aral.distanceKm} км жерде. Ол қалалық 10 кВ желіге тікелей қосылмаған — энергияны облыстық/ұлттық желіге береді. Сондықтан ол қаланың импортын азайтады, бірақ қалалық қосалқы станциялардың жүктемесін төмендетпейді.`
              : lang === "ru"
                ? `Аральская СЭС (Plenitude/BI Group, введена 2 декабря 2026 г., ${ENERGY.aral.annualGWh} ГВт·ч/год) находится в ~${ENERGY.aral.distanceKm} км от Кызылорды. Она не подключена к городским сетям 10 кВ напрямую — выдаёт энергию в областную/единую энергосистему. Поэтому она уменьшает импорт города, но не разгружает городские подстанции.`
                : `The Aral solar plant (Plenitude/BI Group, commissioned 2 Dec 2026, ${ENERGY.aral.annualGWh} GWh/yr) is ~${ENERGY.aral.distanceKm} km from Kyzylorda. It is not wired into the city's 10 kV network; it feeds the regional / national grid. It reduces the city's import, but does not relieve city substations.`}
          </p>
        </div>
      </Panel>
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-slate-400">{label}</span>
      <span className={`font-mono ${strong ? "font-semibold text-white" : "text-slate-200"}`}>{value}</span>
    </div>
  );
}
