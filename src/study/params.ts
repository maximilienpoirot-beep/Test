/** Paramètres scalaires d'un équipement : lecture, bornes, écriture. Commun aux outils d'étude et au copilote. */
import { fullParams } from '../engine/flowsheet';
import type { Dim, Flowsheet, Params, ParamValue, ProcessNode } from '../engine/schema';
import { recP, type ParamSpec } from '../engine/units/base';
import { unitModel } from '../engine/units';
import { show } from '../ui/units';

/** Demande impossible ; le message s'adresse à l'utilisateur */
export class ParamError extends Error {}
export type Scalar = number | string | boolean;
export interface Target {
  key: string; label: string; dim: Dim; min?: number; max?: number;
  options?: { value: string; label: string }[];
  /** Faux si le réglage n'a pas d'effet dans le régime choisi */
  active: boolean;
  get: (p: Params) => Scalar;
  set: (p: Params, v: Scalar) => void;
}
const total = (p: Params) => Object.values(recP(p, 'flows')).reduce((a, b) => a + b, 0);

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
    flow('flows', 'Débit molaire total', total, (q, v) => { const t = total(q), k = Number(v) / t; if (!(t > 0)) throw new ParamError('Débit total nul : précisez le débit d\'un composé.'); q.flows = Object.fromEntries(Object.entries(recP(q, 'flows')).map(([c, n]) => [c, n * k])); }),
    ...fs.compounds.map((c) => flow(`flows.${c.id}`, `Débit de ${c.name}`, (q) => recP(q, 'flows')[c.id] ?? 0, (q, v) => { q.flows = { ...recP(q, 'flows'), [c.id]: Number(v) }; }))];
}
export const showValue = (t: Target, v: Scalar) => (typeof v === 'number' ? show(v, t.dim) : (t.options?.find((o) => o.value === String(v))?.label ?? String(v)));

export function applyTo(node: ProcessNode, t: Target, v: Scalar, full: Params = fullParams(node)) {
  const root = t.key.split('.')[0], work: Params = { [root]: structuredClone(full[root]) as ParamValue };
  t.set(work, v);
  node.params[root] = work[root];
}

/** Comptages : seul un nombre entier a un sens */
const WHOLE = new Set(['N', 'feed', 'nt', 'nc', 'nr', 'passes', 'shells', 'baffles', 'Np']);
export const isWhole = (t: Target) => t.dim === 'none' && WHOLE.has(t.key);

/** Réglages que l'on peut faire varier : des nombres, utilisés dans le régime choisi */
export const variables = (fs: Flowsheet, node: ProcessNode): Target[] => {
  const p = fullParams(node);
  return targets(fs, node).filter((t) => t.active && typeof t.get(p) === 'number' && !(t.key === 'flows' && Number(t.get(p)) <= 0));
};
export const valueOf = (node: ProcessNode, t: Target) => Number(t.get(fullParams(node)));
/** Copie du procédé avec une seule valeur changée ; l'original n'est jamais touché */
export function withValue(fs: Flowsheet, nodeId: string, t: Target, v: number): Flowsheet {
  const next = structuredClone(fs), n = next.nodes.find((x) => x.id === nodeId);
  if (!n) throw new ParamError('Cet équipement n\'est plus dans le procédé.');
  applyTo(n, t, v);
  return next;
}
