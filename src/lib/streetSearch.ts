/**
 * Street search over the OSM street index (public/data/streets.json).
 * Matching is script-agnostic: Kazakh, Russian and Latin spellings are folded to one Latin
 * skeleton, so "Абай", "Абая", "abay" and "Abai" all find "Абай даңғылы".
 */
import type { Lang } from "./i18n";

export interface Street {
  i: number;
  n: string; // OSM name
  kk?: string;
  ru?: string;
  en?: string;
  a?: string[]; // alt / old names
  k: string; // highway class, or "addr" when known only from house addresses
  d: string | null; // microdistrict id
  c: [number, number]; // label point
  b: [number, number, number, number]; // bbox
  h: number; // buildings with this address
  l: number; // length in metres
  g?: [number, number][][]; // line geometry
  p?: [number, number][]; // house points (address-only streets)
}

const CYR: Record<string, string> = {
  а: "a", ә: "a", б: "b", в: "v", г: "g", ғ: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "i", і: "i",
  к: "k", қ: "k", л: "l", м: "m", н: "n", ң: "n", о: "o", ө: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ұ: "u", ү: "u",
  ф: "f", х: "h", һ: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sh", ъ: "", ы: "i", ь: "", э: "e", ю: "iu", я: "ia",
};

/** Words that describe the street type, not its name. */
const STOP = new Set([
  "ulitsa", "ul", "kosesi", "kose", "koshesi", "koshe", "prospekt", "pr", "pr-t", "dangili", "dangil", "pereulok", "per", "tuiik", "tuiyk",
  "mikroraion", "mkr", "md", "shagin", "audan", "avenue", "ave", "street", "st", "lane", "road", "trassa", "shosse", "bulvar", "alleia", "ploshad",
]);

export function fold(s: string): string {
  let out = "";
  for (const ch of s.toLowerCase()) out += CYR[ch] ?? ch;
  return out
    .replace(/kh/g, "h")
    .replace(/q/g, "k")
    .replace(/w/g, "u")
    .replace(/y/g, "i")
    .replace(/j/g, "zh")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function tokens(s: string): string[] {
  return fold(s).split(" ").filter((t) => t && !STOP.has(t));
}

interface Indexed {
  s: Street;
  toks: string[];
  full: string;
}

let cache: Indexed[] | null = null;
let loading: Promise<Indexed[]> | null = null;

export function loadStreets(): Promise<Indexed[]> {
  if (cache) return Promise.resolve(cache);
  loading ??= fetch("/data/streets.json")
    .then((r) => r.json() as Promise<Street[]>)
    .then((list) => {
      cache = list.map((s) => {
        const names = [s.n, s.kk, s.ru, s.en, ...(s.a ?? [])].filter((x): x is string => !!x);
        const toks = [...new Set(names.flatMap(tokens))];
        return { s, toks, full: names.map(fold).join(" | ") };
      });
      return cache;
    });
  return loading;
}

const KIND_BONUS: Record<string, number> = { trunk: 6, primary: 6, secondary: 5, tertiary: 4, unclassified: 2, residential: 2, living_street: 2, addr: 1 };

export function searchStreets(index: Indexed[], query: string, limit = 8): Street[] {
  const q = tokens(query);
  if (!q.length) return [];
  const scored: { s: Street; score: number }[] = [];
  for (const it of index) {
    let score = 0;
    let ok = true;
    for (const qt of q) {
      let best = 0;
      for (const t of it.toks) {
        if (t === qt) best = Math.max(best, 10);
        else if (t.startsWith(qt)) best = Math.max(best, 7 + Math.min(2, qt.length / 3));
        else if (qt.length >= 3 && t.includes(qt)) best = Math.max(best, 4);
        // Russian genitive / Kazakh endings: "абая" ↔ "абай", "токтыбаева" ↔ "токтыбаев"
        else if (qt.length >= 4 && (qt.startsWith(t) && qt.length - t.length <= 2)) best = Math.max(best, 6);
      }
      if (!best) { ok = false; break; }
      score += best;
    }
    if (!ok) continue;
    score += KIND_BONUS[it.s.k] ?? 0;
    score += Math.min(3, Math.log10(1 + it.s.l / 100) + Math.log10(1 + it.s.h));
    scored.push({ s: it.s, score });
  }
  scored.sort((a, b) => b.score - a.score);
  // de-duplicate identical names in the same district (split OSM ways)
  const seen = new Set<string>();
  const out: Street[] = [];
  for (const { s } of scored) {
    const key = `${s.n}|${s.d}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
    if (out.length >= limit) break;
  }
  return out;
}

/** Nearest named street to a point (metres), searching line geometry first, then house addresses. */
export function nearestStreet(index: Indexed[], pt: [number, number], maxM = 400): { street: Street; distM: number } | null {
  const KX = 78900, KY = 111200; // metres per degree at 44.8°N
  const px = pt[0] * KX, py = pt[1] * KY;
  let best: Street | null = null;
  let bd = Infinity;
  for (const { s } of index) {
    const [x0, y0, x1, y1] = s.b;
    // cheap bbox reject
    if (pt[0] < x0 - maxM / KX || pt[0] > x1 + maxM / KX || pt[1] < y0 - maxM / KY || pt[1] > y1 + maxM / KY) continue;
    let d = Infinity;
    if (s.g) {
      for (const line of s.g)
        for (let i = 1; i < line.length; i++) {
          const ax = line[i - 1][0] * KX, ay = line[i - 1][1] * KY, bx = line[i][0] * KX, by = line[i][1] * KY;
          const dx = bx - ax, dy = by - ay;
          const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
          d = Math.min(d, Math.hypot(px - ax - t * dx, py - ay - t * dy));
        }
    } else if (s.p) {
      for (const [x, y] of s.p) d = Math.min(d, Math.hypot(px - x * KX, py - y * KY) + 15); // houses sit off the carriageway
    }
    // prefer real streets over service roads at similar distance
    if (s.k === "service") d += 25;
    if (d < bd) {
      bd = d;
      best = s;
    }
  }
  return best && bd <= maxM ? { street: best, distM: Math.round(bd) } : null;
}

export function streetLabel(s: Street, lang: Lang): string {
  if (lang === "kk") return s.kk ?? s.n;
  if (lang === "ru") return s.ru ?? s.n;
  return s.en ?? s.n;
}

export const KIND_LABEL: Record<string, Record<Lang, string>> = {
  trunk: { kk: "трасса", ru: "трасса", en: "highway" },
  primary: { kk: "магистраль", ru: "магистраль", en: "arterial" },
  secondary: { kk: "магистраль", ru: "магистраль", en: "arterial" },
  tertiary: { kk: "аудандық жол", ru: "районная дорога", en: "collector" },
  residential: { kk: "көше", ru: "улица", en: "street" },
  living_street: { kk: "көше", ru: "улица", en: "street" },
  unclassified: { kk: "жол", ru: "дорога", en: "road" },
  service: { kk: "өткел", ru: "проезд", en: "service road" },
  addr: { kk: "мекенжай бойынша", ru: "по адресам", en: "from addresses" },
};
