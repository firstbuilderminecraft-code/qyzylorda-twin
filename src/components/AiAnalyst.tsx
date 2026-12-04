"use client";

import { useRef, useState } from "react";
import { AlertTriangle, Bot, CheckCircle2, Lightbulb, Loader2, Mic, MicOff, Send, Sparkles, Square } from "lucide-react";
import type { AnalysisResult } from "@/lib/analysis";
import { t, type DictKey, type Lang } from "@/lib/i18n";
import { useVoiceInput } from "@/lib/useVoiceInput";
import { Panel } from "./ui";

export function AiStatusPill({ lang, mode }: { lang: Lang; mode: "gemini" | "local" | null }) {
  if (!mode) return null;
  const live = mode === "gemini";
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold tracking-wide ${live ? "border-emerald-400/40 bg-emerald-500/10 text-emerald-300" : "border-amber-400/40 bg-amber-500/10 text-amber-200"}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${live ? "bg-emerald-400" : "bg-amber-400"} animate-pulse`} />
      {live ? t("aiLive", lang) : t("aiLocal", lang)}
    </span>
  );
}

export function AiPromptBar({
  lang,
  value,
  loading,
  serverStt,
  onChange,
  onSubmit,
}: {
  lang: Lang;
  value: string;
  loading: boolean;
  /** Gemini is configured, so recorded audio can be transcribed on the server. */
  serverStt: boolean;
  onChange: (v: string) => void;
  /** Called with the spoken text when a voice request finishes, or without args on submit. */
  onSubmit: (spoken?: string) => void;
}) {
  const [hint, setHint] = useState<string | null>(null);
  const hintTimer = useRef<number | null>(null);
  const showHint = (key: DictKey) => {
    setHint(t(key, lang));
    if (hintTimer.current) window.clearTimeout(hintTimer.current);
    hintTimer.current = window.setTimeout(() => setHint(null), 4500);
  };
  const voice = useVoiceInput({
    lang,
    serverStt,
    onInterim: onChange,
    onFinal: (text) => {
      onChange(text);
      onSubmit(text);
    },
    onError: showHint,
  });
  const listening = voice.status === "listening";
  const busy = voice.status !== "idle";

  return (
    <div className="relative">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
        className={`ai-bar flex items-center gap-2 rounded-2xl p-1.5 pl-3 ${listening ? "ring-2 ring-rose-400/60" : ""}`}
      >
        <Sparkles size={16} className="shrink-0 text-cyan-300" />
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={listening ? t("voiceListening", lang) : voice.status === "transcribing" ? t("voiceTranscribing", lang) : t("aiPlaceholder", lang)}
          className="min-w-0 flex-1 bg-transparent py-1.5 text-sm text-slate-100 placeholder:text-slate-400/80 outline-none"
          maxLength={600}
          readOnly={busy}
        />
        <button
          type="button"
          onClick={() => (listening ? voice.stop() : voice.start())}
          disabled={loading || voice.status === "transcribing"}
          title={voice.engine ? t("voiceStart", lang) : t("voiceUnsupported", lang)}
          aria-label={t("voiceStart", lang)}
          aria-pressed={listening}
          className={`btn relative grid h-8 w-8 shrink-0 place-items-center rounded-xl disabled:opacity-60 ${listening ? "is-active" : ""} ${voice.engine ? "" : "opacity-70"}`}
        >
          {listening && <span className="absolute inset-0 animate-ping rounded-xl bg-[#ff6b5b]/40" />}
          {voice.status === "transcribing" ? <Loader2 size={15} className="animate-spin" /> : listening ? <Square size={13} fill="currentColor" /> : voice.engine ? <Mic size={15} /> : <MicOff size={15} />}
        </button>
        <button
          type="submit"
          disabled={loading || busy}
          className="btn flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold disabled:opacity-60"
        >
          {loading ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
          <span className="hidden sm:inline">{loading ? t("aiThinking", lang) : t("aiRun", lang)}</span>
        </button>
      </form>
      {hint && (
        <div role="status" className="glass absolute left-1/2 top-full z-30 mt-1.5 -translate-x-1/2 whitespace-nowrap rounded-lg px-3 py-1.5 text-[11px] text-amber-200 max-sm:max-w-[92vw] max-sm:whitespace-normal">
          {hint}
        </div>
      )}
    </div>
  );
}

const RISK_STYLE = {
  low: { cls: "border-emerald-400/40 bg-emerald-500/10 text-emerald-300", key: "riskLow" },
  medium: { cls: "border-amber-400/40 bg-amber-500/10 text-amber-300", key: "riskMedium" },
  high: { cls: "border-orange-400/40 bg-orange-500/10 text-orange-300", key: "riskHigh" },
  critical: { cls: "border-red-400/50 bg-red-500/15 text-red-300", key: "riskCritical" },
} as const;

export function AiResultCard({ lang, result, loading, error, onRun }: { lang: Lang; result: AnalysisResult | null; loading: boolean; error: string | null; onRun: () => void }) {
  return (
    <Panel title={t("aiTitle", lang)} icon={<Bot size={13} />} right={result ? <AiStatusPill lang={lang} mode={result.source} /> : null}>
      {!result && !loading && (
        <button onClick={onRun} className="btn w-full rounded-xl px-3 py-2.5 text-xs font-semibold">
          <Sparkles size={13} className="mr-1.5 inline" />
          {t("aiRun", lang)}
        </button>
      )}
      {loading && (
        <div className="flex items-center gap-2 py-3 text-xs text-cyan-200">
          <Loader2 size={14} className="animate-spin" /> {t("aiThinking", lang)}
        </div>
      )}
      {error && <p className="text-xs text-red-300">{error}</p>}
      {result && !loading && (
        <div className="space-y-3 text-xs">
          <div className="flex items-center gap-2">
            <span className="text-slate-400">{t("risk", lang)}:</span>
            <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide ${RISK_STYLE[result.riskLevel].cls}`}>{t(RISK_STYLE[result.riskLevel].key, lang)}</span>
            {result.simulationAdjustments && (
              <span className="ml-auto flex items-center gap-1 text-[10px] text-emerald-300">
                <CheckCircle2 size={12} /> {t("applied", lang)}
              </span>
            )}
          </div>
          <p className="leading-relaxed text-slate-200">{result.summary}</p>
          <div>
            <h4 className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-amber-300">
              <AlertTriangle size={12} /> {t("bottlenecks", lang)}
            </h4>
            <ul className="space-y-1">
              {result.bottlenecks.map((b, i) => (
                <li key={i} className="rounded-lg border-l-2 border-amber-400/60 bg-amber-400/[0.05] px-2.5 py-1.5 text-slate-200">{b}</li>
              ))}
            </ul>
          </div>
          <div>
            <h4 className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
              <Lightbulb size={12} /> {t("recommendations", lang)}
            </h4>
            <ul className="space-y-1.5">
              {result.recommendations.map((r, i) => (
                <li key={i} className="flex items-start gap-2 rounded-lg border border-emerald-400/15 bg-emerald-400/[0.04] px-2.5 py-2">
                  <span className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full bg-emerald-500/20 text-[9px] font-bold text-emerald-300">{i + 1}</span>
                  <span className="min-w-0 flex-1 text-slate-200">
                    {r.action}
                    <span className={`mt-1.5 block w-fit rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold ${r.impactPercent <= 0 ? "bg-emerald-500/15 text-emerald-300" : "bg-red-500/15 text-red-300"}`}>
                      {r.impactPercent > 0 ? "+" : ""}
                      {r.impactPercent.toFixed(1)}% · {r.metric}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <button onClick={onRun} className="btn w-full rounded-lg px-2 py-1.5 text-[11px]">
            ↻ {t("aiRun", lang)}
          </button>
        </div>
      )}
    </Panel>
  );
}
