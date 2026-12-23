/** Historique des grandeurs calculées pendant la marche dynamique, éclairci quand il s'allonge. */
import type { Dim, Profile, SimulationResult } from '../engine/schema';

export const SPEEDS = [1, 10, 60, 600, 3600, 21600, 86400];
export interface NodeHistory { t: number[]; m: Record<string, { label: string; dim: Dim; y: number[] }> }
export type History = Record<string, NodeHistory>;
const MAX = 400;

export function record(h: History, r: SimulationResult): History {
  const out: History = {}, t = r.time ?? 0;
  for (const [id, n] of Object.entries(r.nodes)) {
    if (!n.metrics.length) continue;
    const old = h[id], thin = (old?.t.length ?? 0) >= MAX ? <T,>(a: T[]) => a.filter((_, i) => i % 2 === 0) : <T,>(a: T[]) => a;
    const e: NodeHistory = { t: [...thin(old?.t ?? []), t], m: {} };
    for (const m of n.metrics) { const y = old ? old.m[m.key]?.y ?? old.t.map(() => m.value) : []; e.m[m.key] = { label: m.label, dim: m.dim, y: [...thin(y), m.value] }; }
    out[id] = e;
  }
  return out;
}
/** Un graphique par grandeur physique, limité aux valeurs qui évoluent */
export function historyProfiles(h: NodeHistory): Profile[] {
  if (h.t.length < 3) return [];
  const by = new Map<string, Profile>(), span = h.t[h.t.length - 1], xDim: Dim = span > 3 * 86400 ? 'jours' : 'duree';
  for (const [key, m] of Object.entries(h.m)) {
    const lo = Math.min(...m.y), hi = Math.max(...m.y);
    if (!Number.isFinite(hi - lo) || hi - lo <= 1e-3 * Math.max(Math.abs(hi), Math.abs(lo), 1e-12)) continue;
    // Les nombres sans unité n'ont pas d'échelle commune
    const g = m.dim === 'none' ? key : m.dim, p = by.get(g);
    if (p) { if (p.series.length < 4) { if (p.series.length === 1) { p.title = 'Évolution'; p.yLabel = 'Valeur'; } p.series.push({ name: m.label, y: m.y }); } } else by.set(g, { key: `h-${g}`, title: `${m.label} au cours du temps`, xLabel: 'Temps', xDim, x: h.t, yLabel: m.label.length > 26 ? 'Valeur' : m.label, yDim: m.dim, series: [{ name: m.label, y: m.y }] });
  }
  return [...by.values()].slice(0, 7);
}
