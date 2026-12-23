/** Paramètres pilotables : lecture, bornes, conversion vers le SI, garde-fou sur l'ampleur du changement. */
import { fullParams } from '../engine/flowsheet';
import { PRESETS } from '../engine/presets';
import type { Dim, Flowsheet, Params, ParamValue, ProcessNode } from '../engine/schema';
import { recP, type ParamSpec } from '../engine/units/base';
import { unitModel } from '../engine/units';
import { acceptedUnits, parseSi, show, unitOf } from '../ui/units';
import type { Patch } from './toolSchemas';

export class ToolError extends Error {}
type Scalar = number | string | boolean;
export interface Target {
  key: string; label: string; dim: Dim; min?: number; max?: number;
  options?: { value: string; label: string }[];
  /** Faux si le réglage n'a pas d'effet dans le régime choisi */
  active: boolean;
  get: (p: Params) => Scalar;
  set: (p: Params, v: Scalar) => void;
}
const plain = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const total = (p: Params) => Object.values(recP(p, 'flows')).reduce((a, b) => a + b, 0);

export function findNode(fs: Flowsheet, id: string): ProcessNode {
  const n = fs.nodes.find((x) => x.id === id) ?? fs.nodes.find((x) => plain(x.name) === plain(id));
  if (!n) throw new ToolError(`Équipement inconnu : « ${id} ». Disponibles : ${fs.nodes.map((x) => `${x.id} (${x.name})`).join(', ')}.`);
  return n;
}
const fromSpec = (s: ParamSpec, p: Params): Target | null => {
  const base = { key: s.key, label: s.label, active: !s.when || s.when(p), get: (q: Params) => q[s.key] as Scalar, set: (q: Params, v: Scalar) => { q[s.key] = v; } };
  if (s.kind === 'number') return { ...base, dim: s.dim, min: s.min, max: s.max };
  if (s.kind === 'select') return { ...base, dim: 'none', options: s.options };
  if (s.kind === 'bool') return { ...base, dim: 'none', options: [{ value: 'true', label: 'oui' }, { value: 'false', label: 'non' }], set: (q, v) => { q[s.key] = v === true || v === 'true'; } };
  return null;
};
/** Paramètres scalaires d'un équipement. La composition d'une alimentation est présentée débit par débit. */
export function targets(fs: Flowsheet, node: ProcessNode): Target[] {
  const p = fullParams(node), list = unitModel(node.type).params.map((s) => fromSpec(s, p)).filter((t) => t !== null);
  if (node.type !== 'feed') return list;
  const flow = (key: string, label: string, get: Target['get'], set: Target['set']): Target => ({ key, label, dim: 'debitMol', min: 0, active: true, get, set });
  return [...list,
    flow('flows', 'Débit molaire total', total, (q, v) => { const t = total(q), k = Number(v) / t; if (!(t > 0)) throw new ToolError('Débit total nul : précisez le débit d\'un composé.'); q.flows = Object.fromEntries(Object.entries(recP(q, 'flows')).map(([c, n]) => [c, n * k])); }),
    ...fs.compounds.map((c) => flow(`flows.${c.id}`, `Débit de ${c.name}`, (q) => recP(q, 'flows')[c.id] ?? 0, (q, v) => { q.flows = { ...recP(q, 'flows'), [c.id]: Number(v) }; }))];
}
export const showValue = (t: Target, v: Scalar) => (typeof v === 'number' ? show(v, t.dim) : (t.options?.find((o) => o.value === String(v))?.label ?? String(v)));

/** Vérifie une demande et la convertit en SI. Lève une ToolError lisible sinon. */
export function resolve(fs: Flowsheet, r: Patch) {
  const node = findNode(fs, r.unitId), list = targets(fs, node), t = list.find((x) => x.key === r.paramKey);
  if (!t) throw new ToolError(`« ${node.name} » n'a pas de paramètre « ${r.paramKey} ». Disponibles : ${list.map((x) => x.key).join(', ')}.`);
  if (t.options) {
    const o = t.options.find((x) => x.value === String(r.value) || plain(x.label) === plain(String(r.value)));
    if (!o) throw new ToolError(`${t.label} : choix possibles ${t.options.map((x) => `${x.value} (${x.label})`).join(', ')}.`);
    return { node, target: t, si: o.value as Scalar };
  }
  const v = typeof r.value === 'number' ? r.value : Number(String(r.value).replace(',', '.'));
  if (typeof r.value === 'boolean' || !Number.isFinite(v)) throw new ToolError(`${t.label} : un nombre est attendu.`);
  const si = parseSi(v, r.unit, t.dim);
  if (si === null) throw new ToolError(`${t.label} : unité « ${r.unit} » non reconnue. Acceptées : ${acceptedUnits(t.dim).join(', ') || 'aucune'}.`);
  // Tolérance d'arrondi : 100 °C converti ne doit pas dépasser une borne à 373,15 K
  const eps = 1e-9 * Math.max(1, Math.abs(si));
  if ((t.min !== undefined && si < t.min - eps) || (t.max !== undefined && si > t.max + eps))
    throw new ToolError(`${t.label} : ${show(si, t.dim)} est hors des bornes (${t.min !== undefined ? show(t.min, t.dim) : '−∞'} à ${t.max !== undefined ? show(t.max, t.dim) : '+∞'}).`);
  return { node, target: t, si: si as Scalar };
}

/** Copie du procédé avec les modifications ; l'original n'est jamais touché. */
export function patched(fs: Flowsheet, patches: Patch[]): Flowsheet {
  const next = structuredClone(fs);
  for (const p of patches) { const { node, target, si } = resolve(next, p), full = fullParams(node); applyTo(node, target, si, full); }
  return next;
}
export function applyTo(node: ProcessNode, t: Target, v: Scalar, full: Params = fullParams(node)) {
  const root = t.key.split('.')[0], work: Params = { [root]: structuredClone(full[root]) as ParamValue };
  t.set(work, v);
  node.params[root] = work[root];
}

/**
 * Garde-fou : un réglage sort de sa plage nominale s'il s'écarte de plus de 50 % de la valeur du scénario chargé
 * (de la valeur actuelle pour un procédé personnel). Un pourcentage se compare en points, une température en kelvins :
 * 50 % d'une température absolue n'aurait pas de sens. Renvoie la raison, ou null.
 */
export function outOfNominal(presetId: string | null, node: ProcessNode, t: Target, v: Scalar): string | null {
  if (typeof v !== 'number') return null;
  const ref = PRESETS.find((p) => p.id === presetId)?.flowsheet.nodes.find((n) => n.id === node.id && n.type === node.type), raw = t.get(fullParams(ref ?? node)), nominal = typeof raw === 'number' ? raw : 0;
  const of = `${show(v, t.dim)} pour une valeur nominale de ${show(nominal, t.dim)}`;
  if (t.dim === 'fraction') return Math.abs(v - nominal) > 0.5 ? `${of} : plus de 50 points d'écart` : null;
  if (t.dim === 'temperature') return Math.abs(v - nominal) > 50 ? `${of} : plus de 50 K d'écart` : null;
  return Math.abs(v - nominal) > 0.5 * Math.abs(nominal) * (1 + 1e-9) ? `${of} : plus de 50 % d'écart` : null;
}
export const describeTarget = (t: Target, p: Params) => ({
  key: t.key, label: t.label, value: showValue(t, t.get(p)), ...(t.options ? { options: t.options.map((o) => o.value) } : { unit: unitOf(t.dim), min: t.min !== undefined ? show(t.min, t.dim) : undefined, max: t.max !== undefined ? show(t.max, t.dim) : undefined }), ...(t.active ? {} : { sansEffet: 'non utilisé dans le régime choisi' }),
});
