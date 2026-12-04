"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Activity, BarChart3, Bot, Building2, Car, Droplets, Info, Layers, SlidersHorizontal, Zap } from "lucide-react";
import { CITY, MAP_VIEW, plannedProjects } from "@/data/kyzylordaData";
import { INFRA_BY_TYPE, type InfraType, type PlacedObject } from "@/data/infrastructure";
import { BASELINE_PARAMS, simulate, type LayerId, type ScenarioParams } from "@/lib/simulationEngine";
import { applyAdjustments, type AnalysisResult } from "@/lib/analysis";
import { crossesRiver, distKm, districtAt } from "@/lib/geo";
import { fmt, LANGS, t, type Lang } from "@/lib/i18n";
import ScenarioPanel from "./ScenarioPanel";
import InfraBuilder from "./InfraBuilder";
import AnalyticsPanel from "./AnalyticsPanel";
import DistrictInspector from "./DistrictInspector";
import AboutModal from "./AboutModal";
import { AiPromptBar, AiResultCard, AiStatusPill } from "./AiAnalyst";
import type { MapToggles } from "./CityMap";
import StreetSearch from "./StreetSearch";
import { loadStreets, nearestStreet, type Street } from "@/lib/streetSearch";
import LocationCard, { type Here } from "./LocationCard";

const CityMap = dynamic(() => import("./CityMap"), { ssr: false });

type MobileTab = "sim" | "build" | "stats" | "ai";

const LAYERS: { id: LayerId; key: "layerStress" | "layerTransport" | "layerWater" | "layerEnergy"; icon: typeof Activity; color: string }[] = [
  { id: "stress", key: "layerStress", icon: Activity, color: "#10B981" },
  { id: "transport", key: "layerTransport", icon: Car, color: "#06B6D4" },
  { id: "water", key: "layerWater", icon: Droplets, color: "#22D3EE" },
  { id: "energy", key: "layerEnergy", icon: Zap, color: "#F59E0B" },
];

let objCounter = 0;

export default function TwinApp() {
  const [lang, setLang] = useState<Lang>("kk");
  const [layer, setLayer] = useState<LayerId>("stress");
  const [params, setParams] = useState<ScenarioParams>(BASELINE_PARAMS);
  const [selected, setSelected] = useState<string | null>(null);
  const [placing, setPlacing] = useState<InfraType | null>(null);
  const [draftStart, setDraftStart] = useState<[number, number] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [toggles, setToggles] = useState<MapToggles>({ buildings: true, districts: true, columns: false, infra: true, roads: true, construction: true });
  const [showLayers, setShowLayers] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState<MobileTab>("sim");
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResult, setAiResult] = useState<AnalysisResult | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiMode, setAiMode] = useState<"gemini" | "local" | null>(null);
  const [street, setStreet] = useState<Street | null>(null);
  const [here, setHere] = useState<Here | null>(null);
  const hereDistrict = useRef<string | null>(null);

  const sim = useMemo(() => simulate(params), [params]);
  const base = useMemo(() => simulate(BASELINE_PARAMS), []);
  const mapObjects = useMemo(() => [...params.objects, ...(params.includeConstruction ? plannedProjects() : [])], [params.objects, params.includeConstruction]);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  useEffect(() => {
    fetch("/api/analyze")
      .then((r) => r.json())
      .then((j: { mode?: "gemini" | "local" }) => setAiMode(j.mode ?? "local"))
      .catch(() => setAiMode("local"));
  }, []);

  const update = useCallback((p: Partial<ScenarioParams>) => setParams((prev) => ({ ...prev, ...p })), []);
  const reset = useCallback(() => {
    setParams(BASELINE_PARAMS);
    setAiResult(null);
    setSelected(null);
    setPlacing(null);
    setDraftStart(null);
  }, []);
  const preset = useCallback((p: Partial<ScenarioParams>) => {
    setParams({ ...BASELINE_PARAMS, objects: params.objects, ...p });
    if (p.targetDistrict && p.targetDistrict !== "all") setSelected(p.targetDistrict);
    if (p.temperature !== undefined || p.solarOffset !== undefined) setLayer(p.solarOffset ? "energy" : "stress");
    if (p.closedBridges) setLayer("transport");
  }, [params.objects]);

  const pick = (tp: InfraType | null) => {
    setPlacing(tp);
    setDraftStart(null);
    setNotice(null);
    if (tp) setMobileTab("build");
  };

  const onMapClick = (pt: [number, number]) => {
    if (!placing) return;
    const spec = INFRA_BY_TYPE[placing];
    if (spec.geometry === "point") {
      const obj: PlacedObject = { id: `obj-${++objCounter}`, type: placing, coords: [pt], districts: [districtAt(pt)], scale: 1 };
      setParams((p) => ({ ...p, objects: [...p.objects, obj] }));
      setSelected(obj.districts[0]);
      setPlacing(null);
      return;
    }
    if (!draftStart) {
      setDraftStart(pt);
      return;
    }
    if (placing === "bridge" && !crossesRiver(draftStart, pt)) {
      setNotice(t("noBridgeCross", lang));
      setDraftStart(null);
      return;
    }
    const ds = [...new Set([districtAt(draftStart), districtAt(pt)])];
    const obj: PlacedObject = { id: `obj-${++objCounter}`, type: placing, coords: [draftStart, pt], districts: ds, scale: 1 };
    setParams((p) => ({ ...p, objects: [...p.objects, obj] }));
    setDraftStart(null);
    setPlacing(null);
    setNotice(null);
  };

  // ---------- geolocation ----------
  const onLocate = useCallback((pt: [number, number], acc: number) => {
    const [w, s, e, n] = CITY.bbox;
    if (pt[0] < w || pt[0] > e || pt[1] < s || pt[1] > n) {
      hereDistrict.current = null;
      setHere({ kind: "out", km: Math.round(distKm(pt, MAP_VIEW.center)) });
      return;
    }
    const district = districtAt(pt);
    // follow the user into a new district, but do not fight their own selection on every GPS tick
    if (hereDistrict.current !== district) setSelected(district);
    hereDistrict.current = district;
    loadStreets()
      .then((idx) => setHere({ kind: "in", pt, acc: Math.round(acc), district, near: nearestStreet(idx, pt) }))
      .catch(() => setHere({ kind: "in", pt, acc: Math.round(acc), district, near: null }));
  }, []);
  const onLocateError = useCallback((code: number) => setHere({ kind: "error", denied: code === 1 }), []);

  const runAi = async (spoken?: string) => {
    setAiLoading(true);
    setAiError(null);
    setMobileTab("ai");
    try {
      const res = await fetch("/api/analyze", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lang, prompt: spoken ?? aiPrompt, params, userDistrict: hereDistrict.current }) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as AnalysisResult;
      setAiResult(data);
      setAiMode(data.source);
      if (data.simulationAdjustments) {
        setParams((p) => applyAdjustments(p, data.simulationAdjustments));
        if (data.simulationAdjustments.targetDistrict && data.simulationAdjustments.targetDistrict !== "all") setSelected(data.simulationAdjustments.targetDistrict);
      }
    } catch (e) {
      setAiError((e as Error).message);
    } finally {
      setAiLoading(false);
    }
  };

  const tabCls = (tab: MobileTab) => `${mobileTab === tab ? "block" : "hidden"} lg:block`;

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-[#14213D] text-slate-100">
      {/* ---------- header ---------- */}
      <header className="z-20 flex items-center gap-3 border-b border-cyan-400/10 bg-[#14213D]/90 px-3 py-2 backdrop-blur lg:px-5">
        <div className="relative grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-cyan-500/30 to-emerald-500/20 ring-1 ring-cyan-400/40">
          <Building2 size={18} className="text-cyan-300" />
          <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-emerald-400 shadow-[0_0_10px_#10B981]" />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-base font-bold tracking-wide text-white lg:text-lg">
            Qyzylorda <span className="text-cyan-300">Twin</span>
          </h1>
          <p className="hidden truncate text-[11px] text-slate-400 sm:block">
            {t("appSubtitle", lang)} · {fmt(CITY.totals.buildings, lang)} {lang === "en" ? "OSM buildings" : lang === "ru" ? "зданий OSM" : "OSM ғимараты"} · {CITY.districts.length} {lang === "en" ? "microdistricts" : lang === "ru" ? "микрорайонов" : "шағын аудан"}
          </p>
        </div>
        <div className="hidden md:block">
          <AiStatusPill lang={lang} mode={aiMode} />
        </div>
        <div className="flex rounded-xl border border-white/10 bg-white/[0.03] p-0.5">
          {LANGS.map((l) => (
            <button key={l.id} onClick={() => setLang(l.id)} className={`btn rounded-lg px-2 py-1 text-[11px] font-semibold ${lang === l.id ? "is-active" : ""}`}>
              {l.label}
            </button>
          ))}
        </div>
        <button onClick={() => setAboutOpen(true)} className="btn flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium">
          <Info size={14} />
          <span className="hidden sm:inline">{t("about", lang)}</span>
        </button>
      </header>

      <main className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
        {/* ---------- left: scenario + builder ---------- */}
        <aside className="order-2 shrink-0 space-y-3 p-3 lg:order-1 lg:w-[340px] lg:overflow-y-auto xl:w-[360px]">
          <div className={tabCls("sim")}>
            <ScenarioPanel lang={lang} params={params} sim={sim} onChange={update} onReset={reset} onPreset={preset} />
          </div>
          <div className={tabCls("build")}>
            <InfraBuilder
              lang={lang}
              placing={placing}
              draftStart={draftStart}
              objects={params.objects}
              notice={notice}
              onPick={pick}
              onScale={(id, scale) => setParams((p) => ({ ...p, objects: p.objects.map((o) => (o.id === id ? { ...o, scale } : o)) }))}
              onRemove={(id) => setParams((p) => ({ ...p, objects: p.objects.filter((o) => o.id !== id) }))}
            />
          </div>
        </aside>

        {/* ---------- map ---------- */}
        <section className="relative order-1 h-[58dvh] shrink-0 lg:order-2 lg:h-auto lg:flex-1">
          <CityMap lang={lang} layer={layer} sim={sim} selected={selected} onSelect={setSelected} placing={placing} draftStart={draftStart} onMapClick={onMapClick} objects={mapObjects} toggles={toggles} street={street} onLocate={onLocate} onLocateError={onLocateError} />

          <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-col gap-2 p-2 lg:p-3">
            <div className="pointer-events-auto mx-auto w-full max-w-2xl">
              <AiPromptBar lang={lang} value={aiPrompt} loading={aiLoading} serverStt={aiMode === "gemini"} onChange={setAiPrompt} onSubmit={runAi} />
            </div>
            <div className="pointer-events-auto flex flex-wrap items-start gap-1.5">
              <div className="order-last w-full sm:ml-auto sm:w-auto">
                <StreetSearch
                  lang={lang}
                  active={street}
                  onPick={(s) => {
                    setStreet(s);
                    if (s.d) setSelected(s.d);
                  }}
                  onClear={() => setStreet(null)}
                />
              </div>
              <div className="glass flex rounded-xl p-1">
                {LAYERS.map((l) => {
                  const Icon = l.icon;
                  const active = layer === l.id;
                  return (
                    <button
                      key={l.id}
                      onClick={() => setLayer(l.id)}
                      className={`btn flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-medium sm:px-2.5 ${active ? "is-active" : ""}`}
                    >
                      <Icon size={13} />
                      <span className="hidden sm:inline">{t(l.key, lang)}</span>
                    </button>
                  );
                })}
              </div>
              <div className="relative">
                <button onClick={() => setShowLayers((s) => !s)} className={`btn flex items-center gap-1.5 rounded-xl px-2.5 py-2 text-[11px] font-medium ${showLayers ? "is-active" : ""}`}>
                  <Layers size={13} /> <span className="hidden sm:inline">{t("layers", lang)}</span>
                </button>
                {showLayers && (
                  <div className="glass absolute left-0 top-full z-10 mt-1 w-56 rounded-xl p-2 text-xs">
                    {([
                      ["buildings", "buildings3d"],
                      ["districts", "districtsLayer"],
                      ["columns", "layerStress"],
                      ["infra", "infraLayer"],
                      ["roads", "roadsLayer"],
                      ["construction", "constructionLayer"],
                    ] as const).map(([k, label]) => (
                      <label key={k} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-white/5">
                        <input type="checkbox" checked={toggles[k]} onChange={(e) => setToggles((tg) => ({ ...tg, [k]: e.target.checked }))} className="accent-cyan-400" />
                        {k === "columns" ? `${t(label, lang)} · 3D` : t(label, lang)}
                      </label>
                    ))}
                  </div>
                )}
              </div>
            </div>
            {here && (
              <div className="pointer-events-auto flex justify-end">
                <LocationCard
                  lang={lang}
                  here={here}
                  onShowStreet={(s) => setStreet(s)}
                  onClose={() => setHere(null)}
                />
              </div>
            )}
          </div>

          {/* legend */}
          <div className="glass pointer-events-none absolute bottom-9 left-2 rounded-xl px-3 py-2 text-[10px] text-slate-300 lg:bottom-3 lg:left-3">
            <div className="mb-1 font-semibold text-slate-200">{t(LAYERS.find((l) => l.id === layer)!.key, lang)} %</div>
            <div className="h-1.5 w-40 rounded-full" style={{ background: "linear-gradient(90deg,#10B981 0%,#10B981 37%,#F59E0B 58%,#EF4444 75%,#BE123C 100%)" }} />
            <div className="mt-0.5 flex justify-between font-mono text-slate-500"><span>0</span><span>45</span><span>70</span><span>90</span><span>120+</span></div>
            <div className="mt-1 text-slate-500">{t("dataSource", lang)} · {CITY.generatedAt}</div>
          </div>
          {placing && (
            <div className="pointer-events-none absolute bottom-16 left-1/2 -translate-x-1/2 rounded-full border border-cyan-300/50 bg-cyan-500/20 px-4 py-1.5 text-xs text-cyan-50 shadow-[0_0_20px_rgba(6,182,212,0.5)] backdrop-blur">
              {INFRA_BY_TYPE[placing].name[lang]} — {INFRA_BY_TYPE[placing].geometry === "line" ? t("infraHintLine", lang) : t("infraHintPoint", lang)}
            </div>
          )}
        </section>

        {/* ---------- right: analytics + inspector + AI ---------- */}
        <aside className="order-3 shrink-0 space-y-3 p-3 lg:w-[380px] lg:overflow-y-auto xl:w-[400px]">
          <div className={`${tabCls("ai")} space-y-3`}>
            <AiResultCard lang={lang} result={aiResult} loading={aiLoading} error={aiError} onRun={() => runAi()} />
          </div>
          <div className={`${tabCls("stats")} space-y-3`}>
            <DistrictInspector lang={lang} id={selected} sim={sim} base={base} onClose={() => setSelected(null)} />
            <AnalyticsPanel lang={lang} layer={layer} sim={sim} base={base} onSelect={setSelected} />
          </div>
        </aside>
      </main>

      {/* ---------- mobile tabs ---------- */}
      <nav className="z-20 grid grid-cols-4 border-t border-cyan-400/10 bg-[#14213D]/95 backdrop-blur lg:hidden">
        {([
          ["sim", SlidersHorizontal, "simulate"],
          ["build", Building2, "build"],
          ["stats", BarChart3, "analytics"],
          ["ai", Bot, "ai"],
        ] as const).map(([id, Icon, key]) => (
          <button key={id} onClick={() => setMobileTab(id)} className={`btn-tab flex flex-col items-center gap-0.5 py-2 text-[10px] ${mobileTab === id ? "is-active" : ""}`}>
            <Icon size={18} />
            {t(key, lang)}
          </button>
        ))}
      </nav>

      <AboutModal lang={lang} open={aboutOpen} onClose={() => setAboutOpen(false)} />
    </div>
  );
}
