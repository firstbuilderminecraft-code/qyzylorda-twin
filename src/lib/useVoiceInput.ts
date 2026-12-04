"use client";

/**
 * Voice input for the AI prompt bar.
 *  1. Web Speech API (Chrome, Edge, Safari): streaming recognition in kk-KZ / ru-RU / en-US.
 *  2. Fallback when the browser has no recogniser, or it fails (no Kazakh model, no network to the
 *     vendor's speech service): record a clip with MediaRecorder, stop on silence, and transcribe it
 *     on the server with Gemini (/api/transcribe). Needs GEMINI_API_KEY.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { DictKey, Lang } from "./i18n";

export type VoiceStatus = "idle" | "listening" | "transcribing";
export type VoiceEngine = "native" | "recorder" | null;

interface RecognitionResult { isFinal: boolean; 0: { transcript: string } }
interface RecognitionEvent { results: ArrayLike<RecognitionResult> }
interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionCtor = new () => Recognition;

const BCP47: Record<Lang, string> = { kk: "kk-KZ", ru: "ru-RU", en: "en-US" };
const MAX_RECORD_MS = 15000;
const SILENCE_MS = 1600;

function nativeCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}
function canRecord() {
  return typeof window !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined";
}

function blobToBase64(b: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(",")[1] ?? "");
    r.onerror = () => rej(r.error);
    r.readAsDataURL(b);
  });
}

interface Options {
  lang: Lang;
  /** Server can transcribe with Gemini. */
  serverStt: boolean;
  onInterim: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (key: DictKey) => void;
}

export function useVoiceInput({ lang, serverStt, onInterim, onFinal, onError }: Options) {
  const [status, setStatus] = useState<VoiceStatus>("idle");
  const [engine, setEngine] = useState<VoiceEngine>(null);
  const nativeBroken = useRef(false);
  const rec = useRef<Recognition | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const cleanup = useRef<(() => void) | null>(null);
  const cbs = useRef({ onInterim, onFinal, onError, lang, serverStt });
  useEffect(() => {
    cbs.current = { onInterim, onFinal, onError, lang, serverStt };
  });

  // decided after mount so server and client render the same markup
  useEffect(() => {
    const pick = () => setEngine(nativeCtor() && !nativeBroken.current ? "native" : serverStt && canRecord() ? "recorder" : null);
    pick();
  }, [serverStt]);

  useEffect(() => () => {
    rec.current?.abort();
    cleanup.current?.();
  }, []);

  // ---------- recorder + Gemini ----------
  const startRecorder = useCallback(async () => {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      cbs.current.onError("micDenied");
      setStatus("idle");
      return;
    }
    const mime = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4", "audio/webm"].find((m) => MediaRecorder.isTypeSupported?.(m)) ?? "";
    const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    recorder.current = mr;
    const chunks: Blob[] = [];
    mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);

    // simple voice-activity detection: stop after a pause once speech was heard
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    let heard = false;
    let quietSince = performance.now();
    const t0 = performance.now();
    const vad = window.setInterval(() => {
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += v * v;
      const rms = Math.sqrt(sum / buf.length);
      const now = performance.now();
      if (rms > 0.025) { heard = true; quietSince = now; }
      if ((heard && now - quietSince > SILENCE_MS) || now - t0 > MAX_RECORD_MS || (!heard && now - t0 > 7000)) {
        if (mr.state === "recording") mr.stop();
      }
    }, 100);
    cleanup.current = () => {
      window.clearInterval(vad);
      stream.getTracks().forEach((tr) => tr.stop());
      void ctx.close();
      if (mr.state === "recording") mr.stop();
    };

    mr.onstop = async () => {
      cleanup.current?.();
      cleanup.current = null;
      recorder.current = null;
      if (!heard || !chunks.length) {
        cbs.current.onError("voiceNothing");
        setStatus("idle");
        return;
      }
      setStatus("transcribing");
      try {
        const blob = new Blob(chunks, { type: mr.mimeType || mime || "audio/webm" });
        const res = await fetch("/api/transcribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ audio: await blobToBase64(blob), mime: blob.type, lang: cbs.current.lang }),
        });
        const j = (await res.json()) as { text?: string };
        if (!res.ok) throw new Error();
        if (j.text?.trim()) cbs.current.onFinal(j.text.trim());
        else cbs.current.onError("voiceNothing");
      } catch {
        cbs.current.onError("voiceError");
      } finally {
        setStatus("idle");
      }
    };
    mr.start(250);
    setStatus("listening");
  }, []);

  // ---------- Web Speech API ----------
  const startNative = useCallback(() => {
    const Ctor = nativeCtor();
    if (!Ctor) return false;
    const r = new Ctor();
    r.lang = BCP47[cbs.current.lang];
    r.interimResults = true;
    r.continuous = false;
    r.maxAlternatives = 1;
    let finalText = "";
    let failed = false;
    let handedOff = false;
    r.onresult = (e) => {
      let fin = "", interim = "";
      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) fin += res[0].transcript;
        else interim += res[0].transcript;
      }
      finalText = fin;
      cbs.current.onInterim((fin + interim).trim());
    };
    r.onerror = (e) => {
      failed = true;
      if (e.error === "aborted") return;
      if (e.error === "no-speech") return cbs.current.onError("voiceNothing");
      if (e.error === "not-allowed") return cbs.current.onError("micDenied");
      // network / language-not-supported / service-not-allowed: the browser's recogniser cannot serve us
      nativeBroken.current = true;
      if (cbs.current.serverStt && canRecord()) {
        handedOff = true;
        setEngine("recorder");
        void startRecorder();
      } else {
        setEngine(null);
        cbs.current.onError("voiceUnsupported");
      }
    };
    r.onend = () => {
      rec.current = null;
      if (!handedOff) setStatus("idle");
      if (!failed) {
        if (finalText.trim()) cbs.current.onFinal(finalText.trim());
        else cbs.current.onError("voiceNothing");
      }
    };
    rec.current = r;
    try {
      r.start();
    } catch {
      return false;
    }
    setStatus("listening");
    return true;
  }, [startRecorder]);

  const start = useCallback(() => {
    if (status !== "idle") return;
    if (engine === "native" && startNative()) return;
    if (engine === "recorder" || (cbs.current.serverStt && canRecord())) {
      void startRecorder();
      return;
    }
    cbs.current.onError("voiceUnsupported");
  }, [engine, status, startNative, startRecorder]);

  const stop = useCallback(() => {
    rec.current?.stop();
    if (recorder.current?.state === "recording") recorder.current.stop();
  }, []);

  return { status, engine, start, stop };
}
