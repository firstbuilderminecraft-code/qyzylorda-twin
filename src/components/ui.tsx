"use client";

import type { ReactNode } from "react";

export function Panel({ title, icon, children, right, className = "" }: { title?: string; icon?: ReactNode; children: ReactNode; right?: ReactNode; className?: string }) {
  return (
    <section className={`glass rounded-2xl p-4 ${className}`}>
      {title && (
        <header className="mb-3 flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-cyan-200/80">
            {icon}
            {title}
          </h2>
          {right}
        </header>
      )}
      {children}
    </section>
  );
}

export function Slider({ label, value, min, max, step = 1, onChange, display, accent = "#06B6D4" }: {
  label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; display: string; accent?: string;
}) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <label className="block">
      <div className="mb-1.5 flex items-baseline justify-between gap-2 text-xs">
        <span className="text-slate-300">{label}</span>
        <span className="font-mono text-[13px] font-semibold" style={{ color: accent }}>{display}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="twin-range w-full"
        style={{ background: `linear-gradient(90deg, ${accent} ${pct}%, rgba(148,163,184,0.18) ${pct}%)`, ["--accent" as string]: accent }}
      />
    </label>
  );
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <button type="button" onClick={() => onChange(!checked)} className="flex w-full items-start gap-3 rounded-xl px-2 py-1.5 text-left transition hover:bg-white/5">
      <span className={`mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition ${checked ? "bg-[#ff6b5b] shadow-[0_0_12px_rgba(255,107,91,0.55)]" : "bg-[#f4ede0]/25"}`}>
        <span className={`h-4 w-4 rounded-full bg-white transition ${checked ? "translate-x-4" : ""}`} />
      </span>
      <span className="text-xs leading-snug text-slate-200">
        {label}
        {hint && <span className="mt-0.5 block text-[11px] text-slate-400">{hint}</span>}
      </span>
    </button>
  );
}

export function Delta({ value, inverse = false, suffix = "%" }: { value: number; inverse?: boolean; suffix?: string }) {
  if (!Number.isFinite(value) || Math.abs(value) < 0.05) return <span className="rounded-md bg-slate-700/60 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">±0{suffix}</span>;
  const worse = inverse ? value < 0 : value > 0;
  return (
    <span className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold ${worse ? "bg-red-500/15 text-red-300" : "bg-emerald-500/15 text-emerald-300"}`}>
      {value > 0 ? "+" : ""}
      {value.toFixed(1)}
      {suffix}
    </span>
  );
}
