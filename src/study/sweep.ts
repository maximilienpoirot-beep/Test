/** Balayage d'un réglage et recherche de la valeur qui atteint un objectif. Chaque point est un calcul complet du moteur sur une copie. */
import type { Flowsheet, SimulationResult } from '../engine/schema';
import { read } from './outputs';
import { isWhole, withValue, type Target } from './params';

export type Solve = (fs: Flowsheet) => Promise<SimulationResult>;
export interface Point { x: number; r: SimulationResult }
export interface Range { min: number; max: number }
/** `wide` : large plage de recherche ; sinon voisinage de la valeur actuelle */
export function defaultRange(t: Target, v: number, wide = false): Range {
  const lo = t.min ?? -Infinity, hi = t.max ?? Infinity;
  let a: number, b: number;
  if (t.dim === 'temperature') { const d = wide ? 80 : 30; a = v - d; b = v + d; }
  else if (t.dim === 'fraction') { const d = wide ? 1 : 0.3; a = v - d; b = v + d; }
  else if (isWhole(t)) { a = wide ? 1 : Math.floor(v / 2); b = Math.ceil(v * (wide ? 4 : 2)); }
  else if (v === 0) { a = 0; b = Number.isFinite(hi) ? hi : 1; }
  else { const k = wide ? 10 : 2; a = v / k; b = v * k; if (v < 0) [a, b] = [b, a]; }
  a = Math.max(a, lo); b = Math.min(b, hi);
  if (isWhole(t)) { a = Math.ceil(a); b = Math.floor(b); }
  return b > a ? { min: a, max: b } : { min: Math.min(v, b), max: Math.max(v, a) };
}
/** Valeurs calculées : régulières, ou resserrées vers le bas quand la plage couvre plusieurs ordres de grandeur */
export function grid({ min, max }: Range, n: number, whole: boolean, log = false): number[] {
  if (whole) { const a = Math.ceil(min), b = Math.floor(max), step = Math.max(1, (b - a) / Math.max(1, n - 1)), out: number[] = []; for (let i = 0; a + i * step <= b + 1e-9; i++) out.push(Math.round(a + i * step)); return [...new Set([...out, b])].filter((x) => x >= a); }
  const l = log && min > 0 && max / min >= 20;
  return Array.from({ length: n }, (_, i) => (i === 0 ? min : i === n - 1 ? max : l ? min * (max / min) ** (i / (n - 1)) : min + ((max - min) * i) / (n - 1)));
}
/** S'arrête sans erreur dès que `stop` répond vrai */
export async function sweep(fs: Flowsheet, nodeId: string, t: Target, xs: number[], solve: Solve, onPoint?: (p: Point[]) => void, stop?: () => boolean): Promise<Point[]> {
  const out: Point[] = [];
  for (const x of xs) { if (stop?.()) break; out.push({ x, r: await solve(withValue(fs, nodeId, t, x)) }); onPoint?.([...out]); }
  return out;
}

export interface Hit { x: number; y: number; r: SimulationResult; /** Faux pour un nombre entier qui encadre l'objectif sans l'atteindre */ exact: boolean }
export interface Search { points: Point[]; hits: Hit[]; /** Valeur calculée la plus proche de l'objectif */ best: { x: number; y: number } | null; /** L'objectif est franchi par un saut, sans être atteint */ jump: Range | null; /** Bornes des valeurs obtenues */ span: Range | null }

export async function seek(fs: Flowsheet, nodeId: string, t: Target, output: string, goal: number, range: Range, solve: Solve, onStep?: (done: number) => void, stop?: () => boolean): Promise<Search> {
  const whole = isWhole(t), pts = new Map<number, Point & { y: number }>();
  const at = async (x: number) => {
    const old = pts.get(x);
    if (old) return old;
    const r = await solve(withValue(fs, nodeId, t, x)), p = { x, r, y: read(fs, r, output) };
    pts.set(x, p); onStep?.(pts.size); return p;
  };
  const sorted = () => [...pts.values()].sort((a, b) => a.x - b.x), good = () => sorted().filter((p) => Number.isFinite(p.y)), gap = (y: number) => Math.abs(y - goal);
  const crossed = () => { const l = sorted(); return l.slice(1).some((p, i) => (p.y - goal) * (l[i].y - goal) <= 0); };
  for (const x of grid(range, 17, whole, true)) { if (stop?.()) break; await at(x); }

  // Un sommet entre deux points peut toucher l'objectif : on resserre autour du plus proche avant de conclure
  for (let k = 0; k < (whole ? 6 : 12) && !crossed() && !stop?.(); k++) {
    const l = sorted(), b = good().reduce<(Point & { y: number }) | null>((a, p) => (!a || gap(p.y) < gap(a.y) ? p : a), null);
    if (!b) break;
    const i = l.indexOf(b), left = l[i - 1], right = l[i + 1], side = !left ? right : !right ? left : right.x - b.x > b.x - left.x ? right : left;
    if (!side) break;
    const x = whole ? Math.round((b.x + side.x) / 2) : (b.x + side.x) / 2;
    if (pts.has(x)) break;
    await at(x);
  }

  const l = sorted(), ys = good().map((p) => p.y), scale = Math.abs(goal) || (ys.length && Math.max(...ys) - Math.min(...ys)) || 1, tol = 1e-7 * scale, hits: Hit[] = [];
  let jump: Range | null = null;
  const add = (p: Point & { y: number }, exact = true) => { if (!hits.some((h) => Math.abs(h.x - p.x) <= 1e-6 * Math.max(Math.abs(p.x), range.max - range.min))) hits.push({ x: p.x, y: p.y, r: p.r, exact }); };
  for (const p of l) if (gap(p.y) <= tol) add(p);
  for (let i = 1; i < l.length && !stop?.(); i++) {
    let a = l[i - 1], b = l[i];
    if (!((a.y - goal) * (b.y - goal) < 0) || gap(a.y) <= tol || gap(b.y) <= tol) continue;
    let fa = a.y - goal, fb = b.y - goal, broken = false;
    // Sécante modifiée, et dichotomie une fois sur trois : converge même sur une courbe très raide
    for (let k = 0; k < 60 && !stop?.(); k++) {
      if (whole ? b.x - a.x <= 1 : b.x - a.x <= 1e-12 * Math.max(Math.abs(a.x), Math.abs(b.x))) break;
      const mid = (a.x + b.x) / 2, s = (a.x * fb - b.x * fa) / (fb - fa), x = whole ? Math.round(mid) : k % 3 === 2 || !(s > a.x && s < b.x) ? mid : s;
      if (pts.has(x)) break;
      const p = await at(x);
      if (!Number.isFinite(p.y)) { broken = true; break; }
      if (gap(p.y) <= tol) { a = b = p; break; }
      if ((p.y - goal) * (a.y - goal) < 0) { b = p; fb = p.y - goal; fa /= 2; } else { a = p; fa = p.y - goal; fb /= 2; }
    }
    if (broken || stop?.()) continue;
    if (a === b) add(a);
    else if (whole) { add(a, false); add(b, false); }
    else { const p = gap(a.y) < gap(b.y) ? a : b; if (gap(p.y) <= 1e-4 * scale) add(p); else jump ??= { min: a.x, max: b.x }; }
  }
  const best = good().reduce<{ x: number; y: number } | null>((a, p) => (!a || gap(p.y) < gap(a.y) ? { x: p.x, y: p.y } : a), null);
  return { points: sorted().map(({ x, r }) => ({ x, r })), hits: hits.sort((a, b) => a.x - b.x), best, jump, span: ys.length ? { min: Math.min(...good().map((p) => p.y)), max: Math.max(...good().map((p) => p.y)) } : null };
}

/** Intervalles où une même alerte critique est présente, pour les signaler sur la courbe */
export function zones(points: Point[]): { from: number; to: number; code: string; nodeId?: string; message: string }[] {
  const open = new Map<string, { from: number; to: number; code: string; nodeId?: string; message: string }>(), out: { from: number; to: number; code: string; nodeId?: string; message: string }[] = [];
  for (const p of points) {
    const now = new Set<string>();
    for (const a of p.r.alerts) {
      if (a.level !== 'critique') continue;
      const k = `${a.nodeId ?? ''}:${a.code}`, z = open.get(k);
      now.add(k);
      if (z) z.to = p.x; else { const n = { from: p.x, to: p.x, code: a.code, nodeId: a.nodeId, message: a.message }; open.set(k, n); out.push(n); }
    }
    for (const k of open.keys()) if (!now.has(k)) open.delete(k);
  }
  return out;
}
