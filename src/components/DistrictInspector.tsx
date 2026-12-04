"use client";

import { MapPin, X } from "lucide-react";
import { DISTRICT_BY_ID } from "@/data/kyzylordaData";
import { stressColor, type SimResult } from "@/lib/simulationEngine";
import { fmt, t, type DictKey, type Lang } from "@/lib/i18n";
import { Delta, Panel } from "./ui";

interface Props {
  lang: Lang;
  id: string | null;
  sim: SimResult;
  base: SimResult;
  onClose: () => void;
}

export default function DistrictInspector({ lang, id, sim, base, onClose }: Props) {
  if (!id || !DISTRICT_BY_ID[id]) {
    return (
      <Panel title={t("inspector", lang)} icon={<MapPin size={13} />}>
        <p className="text-xs text-slate-500">{t("clickDistrict", lang)}</p>
      </Panel>
    );
  }
  const d = DISTRICT_BY_ID[id];
  const s = sim.districts[id], b = base.districts[id];
  const pct = (x: number, y: number) => (y ? ((x - y) / y) * 100 : 0);
  const kmh = lang === "en" ? "km/h" : lang === "ru" ? "км/ч" : "км/сағ";
  const mw = lang === "en" ? "MW" : "МВт";
  const m3 = lang === "en" ? "m³/day" : lang === "ru" ? "м³/сут" : "м³/тәу";

  const rows: { group: string; color: string; items: { k: DictKey; v: string; bv: string; d: number; inverse?: boolean }[] }[] = [
    {
      group: t("layerTransport", lang), color: "#06B6D4",
      items: [
        { k: "congestion", v: `${s.transport.congestion.toFixed(0)}%`, bv: `${b.transport.congestion.toFixed(0)}%`, d: pct(s.transport.congestion, b.transport.congestion) },
        { k: "avgSpeed", v: `${s.transport.speed.toFixed(0)} ${kmh}`, bv: `${b.transport.speed.toFixed(0)}`, d: pct(s.transport.speed, b.transport.speed), inverse: true },
        { k: "vehicles", v: fmt(s.transport.vehicles, lang), bv: fmt(b.transport.vehicles, lang), d: pct(s.transport.vehicles, b.transport.vehicles) },
      ],
    },
    {
      group: t("layerWater", lang), color: "#22D3EE",
      items: [
        { k: "consumption", v: `${fmt(s.water.consumption, lang)} ${m3}`, bv: fmt(b.water.consumption, lang), d: pct(s.water.consumption, b.water.consumption) },
        { k: "pressure", v: `${s.water.pressure.toFixed(0)}%`, bv: `${b.water.pressure.toFixed(0)}%`, d: pct(s.water.pressure, b.water.pressure), inverse: true },
        { k: "reserve", v: `${s.water.reserve.toFixed(0)}%`, bv: `${b.water.reserve.toFixed(0)}%`, d: s.water.reserve - b.water.reserve, inverse: true },
      ],
    },
    {
      group: t("layerEnergy", lang), color: "#F59E0B",
      items: [
        { k: "gridLoad", v: `${s.energy.loadMW.toFixed(1)} ${mw}`, bv: b.energy.loadMW.toFixed(1), d: pct(s.energy.loadMW, b.energy.loadMW) },
        { k: "substationUtil", v: `${s.energy.utilization.toFixed(0)}%`, bv: `${b.energy.utilization.toFixed(0)}%`, d: pct(s.energy.utilization, b.energy.utilization) },
        { k: "peakRisk", v: `${s.energy.peakRisk.toFixed(0)}%`, bv: `${b.energy.peakRisk.toFixed(0)}%`, d: s.energy.peakRisk - b.energy.peakRisk },
      ],
    },
  ];

  const infra = Object.entries(d.infra).filter(([k]) => ["school", "kindergarten", "hospital", "substation", "mall", "university", "power_plant", "water_tower", "water_works"].includes(k));

  return (
    <Panel
      title={t("inspector", lang)}
      icon={<MapPin size={13} />}
      right={
        <button onClick={onClose} className="btn-icon rounded-md p-1" aria-label={t("close", lang)}>
          <X size={14} />
        </button>
      }
    >
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-white">{d.name[lang]}</h3>
          <p className="text-[11px] text-slate-400">
            {d.bank === "left" ? (lang === "kk" ? "Сол жағалау" : lang === "ru" ? "Левый берег" : "Left bank") : lang === "kk" ? "Оң жағалау" : lang === "ru" ? "Правый берег" : "Right bank"} · {d.areaKm2} км²
          </p>
        </div>
        <div className="text-right">
          <div className="font-mono text-2xl font-bold" style={{ color: stressColor(s.stress), textShadow: `0 0 16px ${stressColor(s.stress)}66` }}>{s.stress.toFixed(0)}%</div>
          <Delta value={pct(s.stress, b.stress)} />
        </div>
      </div>
      <div className="mb-3 grid grid-cols-3 gap-2 text-center">
        <Stat label={t("populationShort", lang)} value={fmt(s.population, lang)} />
        <Stat label={t("buildingsCount", lang)} value={fmt(d.buildings, lang)} />
        <Stat label={t("floorArea", lang)} value={`${fmt(d.floorArea / 1000, lang)}k m²`} />
      </div>
      <div className="space-y-3">
        {rows.map((g) => (
          <div key={g.group}>
            <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider" style={{ color: g.color }}>{g.group}</div>
            <table className="w-full text-xs">
              <tbody>
                {g.items.map((it) => (
                  <tr key={it.k} className="border-t border-white/5">
                    <td className="py-1 text-slate-400">{t(it.k, lang)}</td>
                    <td className="py-1 text-right font-mono text-[11px] text-slate-500">{it.bv}</td>
                    <td className="py-1 pl-2 text-right font-mono text-slate-100">{it.v}</td>
                    <td className="w-16 py-1 text-right"><Delta value={it.d} inverse={it.inverse} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
      {infra.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {infra.map(([k, v]) => (
            <span key={k} className="rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] text-slate-300">
              {k.replace("_", " ")}: {v}
            </span>
          ))}
        </div>
      )}
      {d.constructionBuildings > 0 && (
        <p className="mt-2 text-[11px] text-violet-300">
          🏗 {d.constructionBuildings} {lang === "kk" ? "ғимарат салынуда" : lang === "ru" ? "зданий строится" : "buildings under construction"} (≈{fmt(d.constructionResidents, lang)} {t("residents", lang)})
        </p>
      )}
    </Panel>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] px-2 py-1.5">
      <div className="font-mono text-sm font-semibold text-slate-100">{value}</div>
      <div className="text-[9px] uppercase tracking-wider text-slate-500">{label}</div>
    </div>
  );
}
