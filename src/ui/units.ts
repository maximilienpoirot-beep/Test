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

/* ---------- Unités acceptées en entrée (commandes, outils) ---------- */
const u = (k: number, off?: number): UnitDef => ({ unit: '', k, off });
const LEN = { m: u(1), metre: u(1), metres: u(1), cm: u(100), mm: u(1000), millimetres: u(1000), um: u(1e6), microns: u(1e6), km: u(1e-3) };
const TIME = { s: u(1), seconde: u(1), secondes: u(1), min: u(1 / 60), minute: u(1 / 60), minutes: u(1 / 60), h: u(1 / 3600), heure: u(1 / 3600), heures: u(1 / 3600), j: u(1 / 86400), jours: u(1 / 86400) };
const PRES = { pa: u(1), kpa: u(1e-3), mbar: u(1e-2), bar: u(1e-5), bars: u(1e-5), mpa: u(1e-6), atm: u(1 / 101325) };
const RATE = { '1/s': u(1), 's-1': u(1), '1/min': u(60), 'min-1': u(60), '1/h': u(3600), 'h-1': u(3600) };
const KELVIN = { k: u(1), kelvin: u(1), kelvins: u(1) };
const deg = (off?: number) => ({ '°c': u(1, off), c: u(1, off), '°': u(1, off), degre: u(1, off), degres: u(1, off), degrecelsius: u(1, off), degrescelsius: u(1, off) });
const ALT: Partial<Record<Dim, Record<string, UnitDef>>> = {
  fraction: { '%': u(100), pourcent: u(100), pourcents: u(100), points: u(100), point: u(100), fraction: u(1) },
  temperature: { ...KELVIN, ...deg(-273.15) }, dT: { ...KELVIN, ...deg() }, pression: PRES, perteCharge: PRES,
  debitMol: { 'mol/s': u(1), 'kmol/h': u(3.6), 'mol/h': u(3600), 'kmol/s': u(1e-3) }, debitMasse: { 'kg/s': u(1), 'kg/h': u(3600), 't/h': u(3.6) }, debitVol: { 'l/min': u(60000), 'm3/h': u(3600), 'm3/s': u(1), 'l/h': u(3.6e6) },
  puissance: { w: u(1), kw: u(1e-3), mw: u(1e-6), kilowatts: u(1e-3) }, volume: { m3: u(1), metrescubes: u(1), metrecube: u(1), l: u(1000), litres: u(1000), ml: u(1e6) },
  longueur: LEN, petiteLongueur: LEN, micron: LEN, surface: { m2: u(1), metrescarres: u(1), cm2: u(1e4) }, temps: TIME, duree: TIME, jours: TIME,
  UA: { 'w/k': u(1), 'kw/k': u(1e-3) }, U: { 'w/m2/k': u(1), 'kw/m2/k': u(1e-3) }, vitesse: { 'm/s': u(1), 'cm/s': u(100) }, taux: RATE, parSeconde: RATE, parMinute: RATE,
  masse: { kg: u(1), g: u(1000), t: u(1e-3) }, masseVol: { 'kg/m3': u(1), 'g/l': u(1) }, resGateau: { 'm/kg': u(1) }, resSupport: { '1/m': u(1) }, concentration: { 'mol/l': u(1e-3), 'mol/m3': u(1) }, viscosite: { 'pa.s': u(1), 'mpa.s': u(1000) },
};
/** Forme comparable d'une unité : sans accent, espace ni exposant */
export const unitKey = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/²/g, '2').replace(/³/g, '3').replace(/[µμ]/g, 'u').replace(/·/g, '.').replace(/\s+/g, '');
function defOf(d: Dim, unit?: string | null): UnitDef | null {
  if (unit === undefined || unit === null || unit.trim() === '') return DEF[d];
  const k = unitKey(unit);
  if (k === 'si') return { unit: 'SI', k: 1 };
  return unitKey(DEF[d].unit) === k ? DEF[d] : (ALT[d]?.[k] ?? null);
}
/** Valeur en SI ; unité absente = unité affichée par l'interface ; null si l'unité ne convient pas à la grandeur */
export const parseSi = (v: number, unit: string | null | undefined, d: Dim): number | null => { const q = defOf(d, unit); return q && (v - (q.off ?? 0)) / q.k; };
/** Écart en SI : une variation de température ignore le décalage d'origine */
export const parseDelta = (v: number, unit: string | null | undefined, d: Dim): number | null => { const q = defOf(d, unit); return q && v / q.k; };
export const acceptedUnits = (d: Dim): string[] => [...new Set([DEF[d].unit, ...Object.keys(ALT[d] ?? {}), 'SI'])].filter(Boolean);
export const allUnitKeys = (): string[] => [...new Set(Object.values(ALT).flatMap((t) => Object.keys(t)))];
