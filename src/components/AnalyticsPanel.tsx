"use client";

import { Activity, BarChart3, Car, Droplets, Zap } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Cell, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { DISTRICTS } from "@/data/kyzylordaData";
import { layerValue, stressColor, type LayerId, type SimResult } from "@/lib/simulationEngine";
import { fmt, t, type Lang } from "@/lib/i18n";
import { Delta, Panel } from "./ui";

interface Props {
  lang: Lang;
  layer: LayerId;
  sim: SimResult;
  base: SimResult;
  onSelect: (id: string) => void;
}

const pct = (a: number, b: number) => (b ? ((a - b) / b) * 100 : 0);
const tooltipStyle = { background: "rgba(7,11,20,0.95)", border: "1px solid rgba(6,182,212,0.3)", borderRadius: 12, fontSize: 12, color: "#E2E8F0" };

export default function AnalyticsPanel({ lang, layer, sim, base, onSelect }: Props) {
  const c = sim.city, b = base.city;
  const kpis = [
    { key: "kpiStress", icon: Activity, value: `${c.stress.toFixed(0)}%`, delta: pct(c.stress, b.stress), color: stressColor(c.stress) },
    { key: "kpiTraffic", icon: Car, value: `${c.congestion.toFixed(0)}%`, delta: pct(c.congestion, b.congestion), color: stressColor(c.congestion), sub: `${c.speed.toFixed(0)} ${lang === "en" ? "km/h" : lang === "ru" ? "км/ч" : "км/сағ"}` },
    { key: "kpiWater", icon: Droplets, value: `${fmt(c.waterM3 / 1000, lang, 1)}k`, delta: pct(c.waterM3, b.waterM3), color: "#06B6D4", sub: "m³/" + (lang === "en" ? "day" : lang === "ru" ? "сут" : "тәу") },
    { key: "kpiEnergy", icon: Zap, value: `${fmt(c.energyMW, lang, 0)}`, delta: pct(c.energyMW, b.energyMW), color: "#F59E0B", sub: lang === "en" ? "MW" : "МВт" },
  ] as const;

  const chartData = [
    { name: t("layerTransport", lang), base: +b.transportLoad.toFixed(1), sim: +c.transportLoad.toFixed(1) },
    { name: t("layerWater", lang), base: +b.waterLoad.toFixed(1), sim: +c.waterLoad.toFixed(1) },
    { name: t("layerEnergy", lang), base: +b.energyLoad.toFixed(1), sim: +c.energyLoad.toFixed(1) },
    { name: t("layerStress", lang), base: +b.stress.toFixed(1), sim: +c.stress.toFixed(1) },
  ];

  const districtData = DISTRICTS.map((d) => ({
    id: d.id,
    name: d.name[lang],
    value: +layerValue(sim.districts[d.id], layer).toFixed(1),
    base: +layerValue(base.districts[d.id], layer).toFixed(1),
    pop: d.population,
  }))
    .filter((d) => d.pop > 1500)
    .sort((a, b) => b.value - a.value)
    .slice(0, 10);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <div key={k.key} className="glass rounded-2xl p-3">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-slate-400">
                  <Icon size={12} style={{ color: k.color }} />
                  {t(k.key, lang)}
                </span>
                <Delta value={k.delta} />
              </div>
              <div className="mt-1.5 flex items-baseline gap-1.5">
                <span className="font-mono text-2xl font-semibold" style={{ color: k.color, textShadow: `0 0 18px ${k.color}55` }}>{k.value}</span>
                {"sub" in k && <span className="text-[11px] text-slate-400">{k.sub}</span>}
              </div>
            </div>
          );
        })}
      </div>

      <Panel title={t("chartTitle", lang)} icon={<BarChart3 size={13} />}>
        <div className="h-48 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} barGap={3} margin={{ top: 4, right: 4, left: -22, bottom: 0 }}>
              <CartesianGrid stroke="rgba(148,163,184,0.12)" vertical={false} />
              <XAxis dataKey="name" tick={{ fill: "#94A3B8", fontSize: 10 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fill: "#64748B", fontSize: 10 }} axisLine={false} tickLine={false} unit="%" />
              <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "rgba(6,182,212,0.06)" }} formatter={(v) => `${v}%`} />
              <Legend wrapperStyle={{ fontSize: 11, color: "#CBD5E1" }} iconType="circle" iconSize={8} />
              <Bar dataKey="base" name={t("baseline", lang)} fill="#475569" radius={[4, 4, 0, 0]} />
              <Bar dataKey="sim" name={t("simulated", lang)} radius={[4, 4, 0, 0]}>
                {chartData.map((d) => (
                  <Cell key={d.name} fill={stressColor(d.sim)} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Panel>

      <Panel title={`${t("districtChart", lang)} · ${t(layer === "stress" ? "layerStress" : layer === "transport" ? "layerTransport" : layer === "water" ? "layerWater" : "layerEnergy", lang)}`}>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={districtData} layout="vertical" margin={{ top: 0, right: 8, left: 0, bottom: 0 }} barCategoryGap={4}>
              <CartesianGrid stroke="rgba(148,163,184,0.1)" horizontal={false} />
              <XAxis type="number" tick={{ fill: "#64748B", fontSize: 10 }} axisLine={false} tickLine={false} unit="%" />
              <YAxis type="category" dataKey="name" width={86} tick={{ fill: "#CBD5E1", fontSize: 10 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "rgba(6,182,212,0.06)" }} formatter={(v) => `${v}%`} />
              <Bar dataKey="base" name={t("baseline", lang)} fill="#334155" radius={[0, 3, 3, 0]} barSize={6} />
              <Bar dataKey="value" name={t("simulated", lang)} radius={[0, 3, 3, 0]} barSize={8} onClick={(d: { id?: string }) => d.id && onSelect(d.id)} className="cursor-pointer">
                {districtData.map((d) => (
                  <Cell key={d.id} fill={stressColor(d.value)} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Panel>
    </div>
  );
}
