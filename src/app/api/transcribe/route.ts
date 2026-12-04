import { NextResponse } from "next/server";
import { GoogleGenerativeAI } from "@google/generative-ai";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Speech-to-text fallback for browsers without the Web Speech API (Firefox, some in-app browsers)
 * or without Kazakh support. The browser records a short clip with MediaRecorder and sends it here
 * as base64; Gemini transcribes it. Without GEMINI_API_KEY the endpoint answers 501 and the UI
 * hides this path.
 */
const MAX_BASE64 = 4_000_000; // ≈3 MB of audio, under Vercel's 4.5 MB request limit
const LANG_HINT = { kk: "Kazakh (may contain Russian words)", ru: "Russian (may contain Kazakh words)", en: "English" } as const;

function apiKey() {
  const key = process.env.GEMINI_API_KEY;
  return key && key !== "your_api_key_here" ? key : null;
}

export async function GET() {
  return NextResponse.json({ available: !!apiKey() });
}

export async function POST(request: Request) {
  const key = apiKey();
  if (!key) return NextResponse.json({ error: "speech fallback needs GEMINI_API_KEY" }, { status: 501 });

  let body: { audio?: unknown; mime?: unknown; lang?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid JSON" }, { status: 400 });
  }
  const audio = typeof body.audio === "string" ? body.audio : "";
  const mime = typeof body.mime === "string" && /^audio\/[\w.+-]+$/.test(body.mime.split(";")[0]) ? body.mime.split(";")[0] : "audio/webm";
  const lang = body.lang === "ru" || body.lang === "en" ? body.lang : "kk";
  if (!audio || audio.length > MAX_BASE64 || !/^[A-Za-z0-9+/=]+$/.test(audio.slice(0, 200))) {
    return NextResponse.json({ error: "missing or too large audio" }, { status: 400 });
  }

  try {
    const model = new GoogleGenerativeAI(key).getGenerativeModel({ model: "gemini-2.5-flash", generationConfig: { temperature: 0 } });
    const call = model.generateContent([
      { inlineData: { data: audio, mimeType: mime } },
      {
        text: `Transcribe this voice request to a city-planning app for Kyzylorda, Kazakhstan. Expected language: ${LANG_HINT[lang]}. Keep the original language and script (Kazakh in Cyrillic), write numbers as digits, keep place names such as microdistricts (Арай, Сол жағалау, Тасбөгет, Шұғыла, Ақмешіт…). Return only the transcript text, nothing else. If there is no speech, return an empty string.`,
      },
    ]);
    const timeout = new Promise<never>((_, rej) => setTimeout(() => rej(new Error("gemini timeout")), 20000));
    const res = await Promise.race([call, timeout]);
    const text = res.response.text().trim().replace(/^["«]|["»]$/g, "");
    return NextResponse.json({ text });
  } catch (e) {
    console.warn("[transcribe] Gemini failed:", (e as Error).message);
    return NextResponse.json({ error: "transcription failed" }, { status: 502 });
  }
}
