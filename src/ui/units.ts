/** Conversion SI <-> unités ingénieur : seul endroit de l'application où elle a lieu. */
import type { Dim } from '../engine/schema';

interface UnitDef { unit: string; k: number; off?: number }
/** valeur affichée = SI·k + off */
const DEF: Record<Dim, UnitDef> = {
  none: { unit: '', k: 1 }, fraction: { unit: '%', k: 100 }, temperature: { unit: '°C', k: 1, off: -273.15 }, dT: { unit: 'K', k: 1 },
  pression: { unit: 'bar', k: 1e-5 }, perteCharge: { unit: 'mbar', k: 1e-2 }, debitMol: { unit: 'kmol/h', k: 3.6 }, debitMasse: { unit: 'kg/h', k: 3600 },
  debitVol: { unit: 'L/min', k: 60000 }, puissance: { unit: 'kW', k: 1e-3 }, volume: { unit: 'm³', k: 1 }, longueur: { unit: 'm', k: 1 }, petiteLongueur: { unit: 'mm', k: 1000 },
  surface: { unit: 'm²', k: 1 }, temps: { unit: 's', k: 1 }, UA: { unit: 'kW/K', k: 1e-3 }, U: { unit: 'W/m²/K', k: 1 }, vitesse: { unit: 'm/s', k: 1 },
  jours: { unit: 'j', k: 1 / 86400 }, parMinute: { unit: '1/min', k: 60 }, parSeconde: { unit: '1/s', k: 1 }, micron: { unit: 'µm', k: 1e6 }, duree: { unit: 'min', k: 1 / 60 }, concentration: { unit: 'mol/L', k: 1e-3 }, masse: { unit: 'kg', k: 1 }, masseVol: { unit: 'kg/m³', k: 1 }, taux: { unit: '1/h', k: 3600 },
  resGateau: { unit: 'm/kg', k: 1 }, resSupport: { unit: '1/m', k: 1 }, viscosite: { unit: 'mPa·s', k: 1000 },
};
export const unitOf = (d: Dim) => DEF[d].unit;
export const toUi = (v: number, d: Dim) => v * DEF[d].k + (DEF[d].off ?? 0);
export const fromUi = (v: number, d: Dim) => (v - (DEF[d].off ?? 0)) / DEF[d].k;

const NB = '\u202f';
export function fmt(v: number, digits = 3): string {
  if (!Number.isFinite(v)) return 'n.d.';
  const a = Math.abs(v);
  if (a < 1e-12) return '0';
  if (a >= 1e6 || a < 1e-3) {
    const [m, e] = v.toExponential(2).split('e');
    const sup = String(Number(e)).replace(/[-0-9]/g, (c) => (c === '-' ? '⁻' : '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(c)]));
    return `${m.replace('.', ',')}·10${sup}`;
  }
  const dec = Math.max(0, Math.min(4, digits - 1 - Math.floor(Math.log10(a))));
  return v.toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: dec }).replace(/\s/g, NB);
}
export const show = (v: number, d: Dim, digits = 3) => {
  // Les températures gardent une décimale, quel que soit leur ordre de grandeur
  const s = d === 'temperature' ? toUi(v, d).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) : fmt(toUi(v, d), digits);
  return DEF[d].unit ? `${s}${NB}${DEF[d].unit}` : s;
};
export function showDuration(s: number): string {
  if (s < 120) return `${s.toFixed(s < 10 ? 1 : 0).replace('.', ',')} s`;
  if (s >= 2 * 86400) return `${Math.floor(s / 86400)} j ${String(Math.floor((s % 86400) / 3600)).padStart(2, '0')} h`;
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = Math.floor(s % 60);
  return h ? `${h} h ${String(m).padStart(2, '0')}` : `${m} min ${String(r).padStart(2, '0')}`;
}
/** Nombre saisi avec virgule ou point ; NaN si illisible */
export const parseNum = (t: string) => { const v = t.trim().replace(/[\s\u202f]/g, '').replace(',', '.'); return v === '' ? NaN : Number(v); };
