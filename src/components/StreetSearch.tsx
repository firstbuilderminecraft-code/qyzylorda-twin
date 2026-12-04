"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, MapPin, Search, X } from "lucide-react";
import { DISTRICT_BY_ID } from "@/data/kyzylordaData";
import { KIND_LABEL, loadStreets, searchStreets, streetLabel, type Street } from "@/lib/streetSearch";
import { fmt, t, type Lang } from "@/lib/i18n";

interface Props {
  lang: Lang;
  active: Street | null;
  onPick: (s: Street) => void;
  onClear: () => void;
}

export default function StreetSearch({ lang, active, onPick, onClear }: Props) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<Street[]>([]);
  const [cursor, setCursor] = useState(0);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!q.trim()) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      setLoading(true);
      loadStreets()
        .then((idx) => {
          if (cancelled) return;
          setResults(searchStreets(idx, q));
          setCursor(0);
        })
        .finally(() => !cancelled && setLoading(false));
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [q]);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const pick = (s: Street) => {
    onPick(s);
    setQ(streetLabel(s, lang));
    setOpen(false);
  };
  const shown = q.trim() ? results : [];

  return (
    <div ref={box} className="relative w-full sm:w-72">
      <div className="glass flex items-center gap-2 rounded-xl px-2.5 py-1.5">
        {loading ? <Loader2 size={14} className="shrink-0 animate-spin text-cyan-300" /> : <Search size={14} className="shrink-0 text-cyan-300" />}
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => {
            setOpen(true);
            void loadStreets();
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setCursor((c) => Math.min(c + 1, shown.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setCursor((c) => Math.max(c - 1, 0)); }
            else if (e.key === "Enter" && shown[cursor]) { e.preventDefault(); pick(shown[cursor]); }
            else if (e.key === "Escape") setOpen(false);
          }}
          placeholder={t("streetSearch", lang)}
          aria-label={t("streetSearch", lang)}
          className="min-w-0 flex-1 bg-transparent text-xs text-slate-100 outline-none placeholder:text-slate-500"
        />
        {(q || active) && (
          <button
            onClick={() => {
              setQ("");
              setResults([]);
              onClear();
            }}
            className="btn-icon rounded-md p-0.5"
            aria-label={t("close", lang)}
          >
            <X size={13} />
          </button>
        )}
      </div>

      {open && q.trim() && !loading && (
        <ul className="glass absolute left-0 right-0 top-full z-30 mt-1 max-h-80 overflow-y-auto rounded-xl p-1 text-xs">
          {shown.length === 0 && <li className="px-3 py-2 text-slate-500">{t("streetNotFound", lang)}</li>}
          {shown.map((s, i) => (
            <li key={s.i}>
              <button
                onMouseEnter={() => setCursor(i)}
                onClick={() => pick(s)}
                className={`flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left ${i === cursor ? "bg-[#ff6b5b]/25" : "hover:bg-white/5"}`}
              >
                <MapPin size={13} className="mt-0.5 shrink-0 text-cyan-300" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-slate-100">{streetLabel(s, lang)}</span>
                  <span className="block truncate text-[10px] text-slate-400">
                    {s.d ? DISTRICT_BY_ID[s.d]?.name[lang] : "—"} · {KIND_LABEL[s.k]?.[lang] ?? s.k}
                    {s.l > 0 && ` · ${fmt(s.l / 1000, lang, 1)} км`}
                    {s.h > 0 && ` · ${fmt(s.h, lang)} ${t("houses", lang)}`}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
