/** Paramètres pilotables : lecture, bornes, conversion vers le SI, garde-fou sur l'ampleur du changement. */
import { fullParams } from '../engine/flowsheet';
import { PRESETS } from '../engine/presets';
import type { Flowsheet, Params, ProcessNode } from '../engine/schema';
import { applyTo, ParamError, showValue, targets, type Scalar, type Target } from '../study/params';
import { acceptedUnits, parseSi, show, unitOf } from '../ui/units';
import type { Patch } from './toolSchemas';

export { applyTo, showValue, targets, type Target };
/** Demande refusée ; le message s'adresse à l'utilisateur */
export { ParamError as ToolError };
const plain = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

export function findNode(fs: Flowsheet, id: string): ProcessNode {
  const n = fs.nodes.find((x) => x.id === id) ?? fs.nodes.find((x) => plain(x.name) === plain(id));
  if (!n) throw new ParamError(`Équipement inconnu : « ${id} ». Disponibles : ${fs.nodes.map((x) => `${x.id} (${x.name})`).join(', ')}.`);
  return n;
}
/** Vérifie une demande et la convertit en SI. Lève une ParamError lisible sinon. */
export function resolve(fs: Flowsheet, r: Patch) {
  const node = findNode(fs, r.unitId), list = targets(fs, node), t = list.find((x) => x.key === r.paramKey);
  if (!t) throw new ParamError(`« ${node.name} » n'a pas de paramètre « ${r.paramKey} ». Disponibles : ${list.map((x) => x.key).join(', ')}.`);
  if (t.options) {
    const o = t.options.find((x) => x.value === String(r.value) || plain(x.label) === plain(String(r.value)));
    if (!o) throw new ParamError(`${t.label} : choix possibles ${t.options.map((x) => `${x.value} (${x.label})`).join(', ')}.`);
    return { node, target: t, si: o.value as Scalar };
  }
  const v = typeof r.value === 'number' ? r.value : Number(String(r.value).replace(',', '.'));
  if (typeof r.value === 'boolean' || !Number.isFinite(v)) throw new ParamError(`${t.label} : un nombre est attendu.`);
  const si = parseSi(v, r.unit, t.dim);
  if (si === null) throw new ParamError(`${t.label} : unité « ${r.unit} » non reconnue. Acceptées : ${acceptedUnits(t.dim).join(', ') || 'aucune'}.`);
  // Tolérance d'arrondi : 100 °C converti ne doit pas dépasser une borne à 373,15 K
  const eps = 1e-9 * Math.max(1, Math.abs(si));
  if ((t.min !== undefined && si < t.min - eps) || (t.max !== undefined && si > t.max + eps))
    throw new ParamError(`${t.label} : ${show(si, t.dim)} est hors des bornes (${t.min !== undefined ? show(t.min, t.dim) : '−∞'} à ${t.max !== undefined ? show(t.max, t.dim) : '+∞'}).`);
  return { node, target: t, si: si as Scalar };
}

/** Copie du procédé avec les modifications ; l'original n'est jamais touché. */
export function patched(fs: Flowsheet, patches: Patch[]): Flowsheet {
  const next = structuredClone(fs);
  for (const p of patches) { const { node, target, si } = resolve(next, p), full = fullParams(node); applyTo(node, target, si, full); }
  return next;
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
