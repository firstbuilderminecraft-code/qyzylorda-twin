"use client";

import { Building2, Factory, GraduationCap, Hospital, Landmark, MousePointerClick, Route, School, ShoppingBag, Sun, Trash2, Trees, Waves, Droplets, Zap, Flame, Recycle, X } from "lucide-react";
import type { ComponentType } from "react";
import { DISTRICT_BY_ID } from "@/data/kyzylordaData";
import { INFRA_BY_TYPE, INFRA_CATALOG, type InfraType, type PlacedObject } from "@/data/infrastructure";
import { fmt, t, type Lang } from "@/lib/i18n";
import { Panel } from "./ui";

const ICONS: Record<InfraType, ComponentType<{ size?: number; className?: string }>> = {
  bridge: Waves, road: Route, chp: Flame, solar: Sun, substation: Zap, hospital: Hospital, school: School, kindergarten: Landmark,
  university: GraduationCap, mall: ShoppingBag, residential: Building2, water_treatment: Droplets, wastewater: Recycle, factory: Factory, park: Trees,
};

interface Props {
  lang: Lang;
  placing: InfraType | null;
  draftStart: [number, number] | null;
  objects: PlacedObject[];
  notice: string | null;
  onPick: (t: InfraType | null) => void;
  onScale: (id: string, scale: number) => void;
  onRemove: (id: string) => void;
}

export default function InfraBuilder({ lang, placing, draftStart, objects, notice, onPick, onScale, onRemove }: Props) {
  const spec = placing ? INFRA_BY_TYPE[placing] : null;
  return (
    <div className="space-y-3">
      <Panel title={t("infraBuilder", lang)} icon={<Building2 size={13} />}>
        <div className="grid grid-cols-3 gap-1.5">
          {INFRA_CATALOG.map((s) => {
            const Icon = ICONS[s.type];
            const active = placing === s.type;
            return (
              <button
                key={s.type}
                onClick={() => onPick(active ? null : s.type)}
                className={`btn flex flex-col items-center gap-1 rounded-xl px-1.5 py-2 text-center text-[10px] leading-tight ${active ? "is-active" : ""}`}
                title={s.name[lang]}
              >
                <Icon size={16} className="shrink-0" />
                <span className="line-clamp-2">{s.name[lang]}</span>
              </button>
            );
          })}
        </div>
        {spec && (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-cyan-400/30 bg-cyan-400/10 px-3 py-2 text-xs text-cyan-100">
            <MousePointerClick size={14} className="shrink-0 animate-pulse" />
            <span className="flex-1">
              <b>{spec.name[lang]}</b>: {spec.geometry === "line" ? (draftStart ? "2/2 · " : "1/2 · ") + t("infraHintLine", lang) : t("infraHintPoint", lang)}
            </span>
            <button onClick={() => onPick(null)} className="btn-icon rounded-md p-1" aria-label={t("cancel", lang)}>
              <X size={14} />
            </button>
          </div>
        )}
        {notice && <div className="mt-2 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">{notice}</div>}
      </Panel>

      <Panel title={`${t("placed", lang)} (${objects.length})`}>
        {objects.length === 0 ? (
          <p className="text-xs text-slate-500">{t("none", lang)}</p>
        ) : (
          <ul className="space-y-2">
            {objects.map((o) => {
              const s = INFRA_BY_TYPE[o.type];
              const Icon = ICONS[o.type];
              return (
                <li key={o.id} className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg" style={{ background: s.color + "33", color: s.color }}>
                      <Icon size={13} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-slate-100">{o.label?.[lang] ?? s.name[lang]}</span>
                      <span className="block truncate text-[10px] text-slate-400">{o.districts.map((d) => DISTRICT_BY_ID[d]?.name[lang] ?? d).join(" ↔ ")}</span>
                    </span>
                    <button onClick={() => onRemove(o.id)} className="btn-icon rounded-md p-1" aria-label={t("remove", lang)}>
                      <Trash2 size={13} />
                    </button>
                  </div>
                  <div className="mt-2 flex items-center gap-2 text-[10px] text-slate-400">
                    <span>{t("scale", lang)}</span>
                    <input type="range" min={0.25} max={3} step={0.25} value={o.scale} onChange={(e) => onScale(o.id, Number(e.target.value))} className="twin-range flex-1" style={{ ["--accent" as string]: s.color }} />
                    <span className="w-24 text-right font-mono text-slate-200">
                      {fmt(s.baseSize * o.scale, lang, s.baseSize * o.scale < 10 ? 1 : 0)} {s.sizeLabel[lang]}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}
