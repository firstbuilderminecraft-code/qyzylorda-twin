import { NextResponse } from "next/server";
import { GoogleGenerativeAI, SchemaType, type ResponseSchema } from "@google/generative-ai";
import { DISTRICTS, DISTRICT_BY_ID } from "@/data/kyzylordaData";
import { BASELINE_PARAMS, simulate, type ScenarioParams } from "@/lib/simulationEngine";
import {
  applyAdjustments,
  localAnalyze,
  metricsSnapshot,
  sanitizeAdjustments,
  worstRisk,
  type AnalysisResult,
  type AnalyzeRequest,
  type RiskLevel,
  type SimulationAdjustments,
} from "@/lib/analysis";
import type { Lang } from "@/lib/i18n";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SCHEMA: ResponseSchema = {
  type: SchemaType.OBJECT,
  properties: {
    simulationAdjustments: {
      type: SchemaType.OBJECT,
      nullable: true,
      properties: {
        targetDistrict: { type: SchemaType.STRING, nullable: true, description: "district id from the list, or 'all'" },
        populationDelta: { type: SchemaType.NUMBER, nullable: true, description: "new residents 0..30000" },
        temperature: { type: SchemaType.NUMBER, nullable: true, description: "ambient °C -20..48" },
        transportDelta: { type: SchemaType.NUMBER, nullable: true, description: "% change of peak trips in target" },
        energyDelta: { type: SchemaType.NUMBER, nullable: true, description: "% change of electricity demand in target" },
        waterDelta: { type: SchemaType.NUMBER, nullable: true, description: "% change of water demand in target" },
        solarOffset: { type: SchemaType.NUMBER, nullable: true, description: "% rooftop solar 0..40" },
        transportOpt: { type: SchemaType.NUMBER, nullable: true, description: "% public transport optimisation 0..50" },
        closeBusiestBridge: { type: SchemaType.BOOLEAN, nullable: true },
      },
    },
    riskLevel: { type: SchemaType.STRING, format: "enum", enum: ["low", "medium", "high", "critical"] },
    summary: { type: SchemaType.STRING },
    bottlenecks: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING } },
    recommendations: {
      type: SchemaType.ARRAY,
      items: {
        type: SchemaType.OBJECT,
        properties: {
          action: { type: SchemaType.STRING },
          impactPercent: { type: SchemaType.NUMBER, description: "estimated % change of the metric (negative = improvement)" },
          metric: { type: SchemaType.STRING },
        },
        required: ["action", "impactPercent", "metric"],
      },
    },
  },
  required: ["riskLevel", "summary", "bottlenecks", "recommendations"],
};

const LANG_NAME: Record<Lang, string> = { kk: "Kazakh (Қазақ тілі, Cyrillic)", ru: "Russian", en: "English" };

function isParams(p: unknown): p is ScenarioParams {
  return !!p && typeof p === "object" && "temperature" in p && "objects" in p;
}

async function geminiAnalyze(req: AnalyzeRequest, key: string): Promise<AnalysisResult> {
  const genAI = new GoogleGenerativeAI(key);
  const model = genAI.getGenerativeModel({
    model: "gemini-2.5-flash",
    generationConfig: { responseMimeType: "application/json", responseSchema: SCHEMA, temperature: 0.35 },
  });
  const sim = simulate(req.params);
  const snapshot = metricsSnapshot(sim, req.lang);
  const objects = req.params.objects.map((o) => ({ type: o.type, districts: o.districts, scale: o.scale, planned: !!o.planned }));
  const prompt = `You are the AI urban planner of "Qyzylorda Twin", a digital twin of Kyzylorda, Kazakhstan (≈352k residents, hot dry summers up to +45°C, the Syr Darya river splits the old right bank from the growing Left Bank (Сол жағалау); river crossings are a known choke point).
The model is built from every OpenStreetMap building (${DISTRICTS.length} microdistricts). Energy facts: a new 240 MW gas CCGT CHP (AKSA Energy) runs in Kyzylorda; the 30 MW Aral solar plant (commissioned 2 Dec 2026, ~370 km away) feeds the regional/national grid, so it reduces the city's import over 220 kV but does NOT relieve city substations or 10 kV feeders.

District ids: ${DISTRICTS.map((d) => `${d.id}=${d.name.kk}/${d.name.ru}`).join(", ")}.

Current scenario parameters: ${JSON.stringify({ ...req.params, objects: undefined })}
Placed / planned infrastructure objects: ${JSON.stringify(objects)}
Current simulated metrics: ${JSON.stringify(snapshot)}

${req.userDistrict && DISTRICT_BY_ID[req.userDistrict] ? `The user is physically in district "${req.userDistrict}" (from browser GPS); words like "here", "near me", "my district", "осында", "менің ауданым", "здесь", "у меня" refer to it.
` : ""}User request (may be a speech-to-text transcript with recognition errors, missing punctuation or spelled-out numbers — interpret the intent): """${req.prompt.slice(0, 800) || "(none – analyse the current slider state)"}"""

Tasks:
1. If the user describes a scenario, translate it into simulationAdjustments (only fields that change; use district ids exactly). Otherwise return null.
2. riskLevel for the scenario.
3. summary: 2-3 sentences, executive tone, with concrete numbers.
4. bottlenecks: 2-3 specific district or infrastructure risks naming districts/bridges.
5. recommendations: exactly 3 actionable urban-planning measures for Kyzylorda with estimated impactPercent and the metric affected.
Write ALL text in ${LANG_NAME[req.lang]}.`;

  const call = model.generateContent(prompt);
  const timeout = new Promise<never>((_, rej) => setTimeout(() => rej(new Error("gemini timeout")), 20000));
  const res = await Promise.race([call, timeout]);
  const parsed = JSON.parse(res.response.text()) as {
    simulationAdjustments?: SimulationAdjustments | null;
    riskLevel: RiskLevel;
    summary: string;
    bottlenecks: string[];
    recommendations: { action: string; impactPercent: number; metric: string }[];
  };
  const adjustments = sanitizeAdjustments(parsed.simulationAdjustments ?? null);
  const after = simulate(applyAdjustments(req.params, adjustments));
  const validRisk: RiskLevel[] = ["low", "medium", "high", "critical"];
  return {
    source: "gemini",
    simulationAdjustments: adjustments,
    riskLevel: validRisk.includes(parsed.riskLevel) ? parsed.riskLevel : worstRisk(after),
    summary: String(parsed.summary ?? ""),
    bottlenecks: (parsed.bottlenecks ?? []).slice(0, 3).map(String),
    recommendations: (parsed.recommendations ?? []).slice(0, 3).map((r) => ({ action: String(r.action), impactPercent: Number(r.impactPercent) || 0, metric: String(r.metric ?? "") })),
  };
}

/** Lets the UI show "Gemini AI Live" vs "Local Simulation AI" before the first request. */
export async function GET() {
  const key = process.env.GEMINI_API_KEY;
  return NextResponse.json({ mode: key && key !== "your_api_key_here" ? "gemini" : "local" });
}

export async function POST(request: Request) {
  let body: Partial<AnalyzeRequest>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid JSON" }, { status: 400 });
  }
  const lang: Lang = body.lang === "ru" || body.lang === "en" ? body.lang : "kk";
  const req: AnalyzeRequest = {
    lang,
    prompt: typeof body.prompt === "string" ? body.prompt : "",
    params: isParams(body.params) ? { ...BASELINE_PARAMS, ...body.params } : BASELINE_PARAMS,
    userDistrict: typeof body.userDistrict === "string" && DISTRICT_BY_ID[body.userDistrict] ? body.userDistrict : null,
  };

  const key = process.env.GEMINI_API_KEY;
  if (key && key !== "your_api_key_here") {
    try {
      return NextResponse.json(await geminiAnalyze(req, key));
    } catch (e) {
      console.warn("[analyze] Gemini failed, using local analyst:", (e as Error).message);
    }
  }
  return NextResponse.json(localAnalyze(req));
}
