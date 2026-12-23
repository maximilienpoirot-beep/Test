/** Échelle thermique partagée par le PFD et la 3D : bleu, cyan, jaune, orange, rouge. */
import type { SimulationResult } from '../engine/schema';

const STOPS: [number, number, number][] = [[29, 78, 216], [34, 184, 207], [245, 213, 71], [242, 140, 40], [215, 38, 61]];
export interface ThermalRange { min: number; max: number }

export function thermalRgb(T: number, r: ThermalRange): [number, number, number] {
  const u = Math.min(1, Math.max(0, (T - r.min) / (r.max - r.min))) * (STOPS.length - 1), i = Math.min(STOPS.length - 2, Math.floor(u)), w = u - i;
  // Mélange en intensité lumineuse pour éviter les teintes ternes
  return STOPS[i].map((a, k) => Math.round(Math.sqrt((1 - w) * a * a + w * STOPS[i + 1][k] ** 2))) as [number, number, number];
}
export const thermalCss = (T: number, r: ThermalRange) => `rgb(${thermalRgb(T, r).join(' ')})`;
export const THERMAL_GRADIENT = `linear-gradient(to right, ${Array.from({ length: 13 }, (_, i) => thermalCss(i, { min: 0, max: 12 })).join(',')})`;

/** Bornes communes à toute la scène, arrondies à 10 K et larges d'au moins 40 K */
export function rangeOf(res: SimulationResult | null): ThermalRange {
  let min = Infinity, max = -Infinity;
  const add = (T: number) => { if (Number.isFinite(T)) { min = Math.min(min, T); max = Math.max(max, T); } };
  if (res) {
    for (const s of Object.values(res.streams)) if (s.m > 0) add(s.T);
    for (const n of Object.values(res.nodes)) if (!n.alerts.some((a) => a.code === 'ARRET')) { n.visual.T.forEach(add); n.visual.T2?.forEach(add); }
  }
  if (min > max) return { min: 283.15, max: 373.15 };
  min = Math.floor((min - 273.15) / 10) * 10 + 273.15; max = Math.ceil((max - 273.15) / 10) * 10 + 273.15;
  if (max - min < 40) { const c = (max + min) / 2; min = c - 20; max = c + 20; }
  return { min, max };
}
