"use client";

import { LocateFixed, Navigation, X } from "lucide-react";
import { DISTRICT_BY_ID } from "@/data/kyzylordaData";
import { streetLabel, type Street } from "@/lib/streetSearch";
import { fmt, t, type Lang } from "@/lib/i18n";

export type Here =
  | { kind: "in"; pt: [number, number]; acc: number; district: string; near: { street: Street; distM: number } | null }
  | { kind: "out"; km: number }
  | { kind: "error"; denied: boolean };

export default function LocationCard({ lang, here, onShowStreet, onClose }: { lang: Lang; here: Here; onShowStreet: (s: Street) => void; onClose: () => void }) {
  return (
    <div className="glass flex max-w-full items-start gap-2.5 rounded-xl px-3 py-2 text-xs sm:max-w-sm">
      <LocateFixed size={15} className={`mt-0.5 shrink-0 ${here.kind === "in" ? "text-cyan-300" : "text-amber-300"}`} />
      <div className="min-w-0 flex-1">
        {here.kind === "in" && (
          <>
            <div className="font-semibold text-slate-100">
              {t("youAreHere", lang)}: <span className="text-cyan-200">{DISTRICT_BY_ID[here.district]?.name[lang] ?? here.district}</span>
            </div>
            {here.near && (
              <div className="mt-0.5 truncate text-slate-300">
                {t("nearStreet", lang)}: {streetLabel(here.near.street, lang)}
                <span className="text-slate-500"> · {fmt(here.near.distM, lang)} м</span>
              </div>
            )}
            <div className="mt-0.5 text-[10px] text-slate-500">
              {t("accuracy", lang)} ±{fmt(here.acc, lang)} м
            </div>
            {here.near && (
              <button onClick={() => onShowStreet(here.near!.street)} className="btn mt-1.5 inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px]">
                <Navigation size={11} /> {t("showStreet", lang)}
              </button>
            )}
          </>
        )}
        {here.kind === "out" && <div className="text-amber-200">{t("outsideCity", lang).replace("{km}", fmt(here.km, lang))}</div>}
        {here.kind === "error" && <div className="text-amber-200">{t(here.denied ? "geoDenied" : "geoUnavailable", lang)}</div>}
      </div>
      <button onClick={onClose} className="btn-icon rounded-md p-0.5" aria-label={t("close", lang)}>
        <X size={13} />
      </button>
    </div>
  );
}
