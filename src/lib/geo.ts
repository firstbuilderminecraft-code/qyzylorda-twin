import { CITY, DISTRICTS } from "@/data/kyzylordaData";

type P = [number, number];
const KX = 78.9; // km per degree lon at 44.8°N
const KY = 111.2;

function sideOfRiver(pt: P): number {
  const line = CITY.river;
  let best = Infinity;
  let side = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i];
    const ax = a[0] * KX, ay = a[1] * KY, bx = b[0] * KX, by = b[1] * KY, px = pt[0] * KX, py = pt[1] * KY;
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
    const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    if (d < best) {
      best = d;
      side = Math.sign(dx * (py - ay) - dy * (px - ax));
    }
  }
  return side;
}

const RIGHT_SIDE = sideOfRiver([65.5, 44.845]);

export function bankOf(pt: P): "right" | "left" {
  return sideOfRiver(pt) === RIGHT_SIDE ? "right" : "left";
}

export function distKm(a: P, b: P): number {
  return Math.hypot((a[0] - b[0]) * KX, (a[1] - b[1]) * KY);
}

/** Microdistrict of a point: nearest district centre on the same river bank. */
export function districtAt(pt: P): string {
  const bank = bankOf(pt);
  let best = DISTRICTS[0].id;
  let bd = Infinity;
  for (const d of DISTRICTS) {
    if (d.bank !== bank) continue;
    const dist = Math.min(distKm(pt, d.center), distKm(pt, d.anchor));
    if (dist < bd) {
      bd = dist;
      best = d.id;
    }
  }
  return best;
}

function segX(p1: P, p2: P, p3: P, p4: P) {
  const d = (a: P, b: P, c: P) => (c[0] - a[0]) * (b[1] - a[1]) - (b[0] - a[0]) * (c[1] - a[1]);
  return d(p3, p4, p1) * d(p3, p4, p2) < 0 && d(p1, p2, p3) * d(p1, p2, p4) < 0;
}

export function crossesRiver(a: P, b: P): boolean {
  const r = CITY.river;
  for (let i = 1; i < r.length; i++) if (segX(a, b, r[i - 1], r[i])) return true;
  return bankOf(a) !== bankOf(b);
}

export function lengthKm(coords: P[]): number {
  let s = 0;
  for (let i = 1; i < coords.length; i++) s += distKm(coords[i - 1], coords[i]);
  return s;
}
