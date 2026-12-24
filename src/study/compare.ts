/** Écarts entre deux versions d'un procédé : réglages, structure, résultats. Aucun calcul de procédé ici, seulement des différences. */
import { fullParams } from '../engine/flowsheet';
import type { Dim, Flowsheet, ProcessNode, SimulationResult } from '../engine/schema';
import { unitModel } from '../engine/units';
import { fmt, show, toUi, unitOf } from '../ui/units';
import { outputs, read } from './outputs';
import { showValue, targets } from './params';

export interface Line { unit: string; label: string; a: string; b: string; delta?: string; changed: boolean }
export interface Comparison { settings: Line[]; structure: string[]; results: Line[]; /** Équipements présents dans les deux versions */ shared: number }

const same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y);
const pairs = (a: Flowsheet, b: Flowsheet): [ProcessNode, ProcessNode][] => a.nodes.flatMap((n) => { const m = b.nodes.find((x) => x.id === n.id && x.type === n.type); return m ? [[n, m] as [ProcessNode, ProcessNode]] : []; });
const title = (n: ProcessNode, m: ProcessNode) => (n.name === m.name ? n.name : `${n.name} / ${m.name}`);

/** Écart lisible : kelvins pour une température, points pour un pourcentage, pour cent sinon. Un pourcentage n'a de sens qu'entre deux valeurs positives */
export function gap(a: number, b: number, d: Dim): string {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return '';
  const v = b - a, sign = v > 0 ? '+' : v < 0 ? '−' : '';
  if (v === 0) return '';
  if (d === 'temperature' || d === 'dT') return `${sign}${show(Math.abs(v), 'dT')}`;
  if (d === 'fraction') return `${sign}${fmt(Math.abs(toUi(v, d)))} pt`;
  return a <= 0 || b < 0 ? `${sign}${fmt(Math.abs(v) * toUi(1, d))} ${unitOf(d)}`.trim() : `${sign}${fmt(Math.abs((100 * v) / a))} %`;
}
function settings(a: Flowsheet, b: Flowsheet): Line[] {
  const ids = [...new Set([...a.compounds, ...b.compounds].map((c) => c.id))], comps = ids.map((id) => [...a.compounds, ...b.compounds].find((c) => c.id === id)!), names = (fs: Flowsheet, v: unknown) => (Array.isArray(v) && !v.includes('*') ? v.map((id) => fs.reactions.find((r) => r.id === id)?.name ?? id).join(', ') || 'aucune' : 'toutes');
  return pairs(a, b).flatMap(([n, m]) => {
    const p = fullParams(n), q = fullParams(m), unit = title(n, m), ta = targets({ ...a, compounds: comps }, n), tb = targets({ ...b, compounds: comps }, m), out: Line[] = [];
    for (const s of ta) {
      const t = tb.find((x) => x.key === s.key), x = s.get(p), y = t?.get(q);
      if (!t || x === y || y === undefined || !(s.active || t.active)) continue;
      const va = showValue(s, x), vb = showValue(t, y);
      if (va !== vb) out.push({ unit, label: s.label, a: va, b: vb, delta: typeof x === 'number' && typeof y === 'number' ? gap(x, y, s.dim) : undefined, changed: true });
    }
    if (unitModel(n.type).params.some((s) => s.kind === 'reactions') && !same(p.reactions, q.reactions)) out.push({ unit, label: 'Réactions actives', a: names(a, p.reactions), b: names(b, q.reactions), changed: true });
    return out;
  });
}
function structure(a: Flowsheet, b: Flowsheet): string[] {
  const out: string[] = [], shared = new Set(pairs(a, b).map(([n]) => n.id)), list = (t: string[]) => t.join(', ');
  const only = (x: Flowsheet) => x.nodes.filter((n) => !shared.has(n.id)).map((n) => n.name), oa = only(a), ob = only(b);
  if (oa.length) out.push(`Seulement dans A : ${list(oa)}.`);
  if (ob.length) out.push(`Seulement dans B : ${list(ob)}.`);
  const wires = (x: Flowsheet) => x.edges.filter((e) => shared.has(e.source) && shared.has(e.target)).map((e) => `${e.source}.${e.sourcePort}>${e.target}.${e.targetPort}`).sort();
  if (!same(wires(a), wires(b))) out.push('Les liaisons entre les équipements communs sont différentes.');
  const kin = (x: Flowsheet, y: Flowsheet) => x.reactions.filter((r) => { const q = y.reactions.find((z) => z.id === r.id); return !q || !same(q, r); }).map((r) => r.name), rx = [...new Set([...kin(a, b), ...kin(b, a)])];
  if (rx.length) out.push(`Réactions différentes : ${list(rx)}.`);
  const props = a.compounds.filter((c) => { const q = b.compounds.find((z) => z.id === c.id); return q && !same({ ...q, color: '' }, { ...c, color: '' }); }).map((c) => c.name);
  if (props.length) out.push(`Composés aux propriétés différentes : ${list(props)}.`);
  if (!same(a.thermo, b.thermo)) out.push('Les hypothèses de thermodynamique sont différentes.');
  return out;
}
export function compare(a: Flowsheet, ra: SimulationResult, b: Flowsheet, rb: SimulationResult): Comparison {
  const both = pairs(a, b), la = outputs(a, ra), lb = outputs(b, rb), results: Line[] = [];
  for (const [n, m] of both) for (const o of la.filter((x) => x.nodeId === n.id)) {
    // Dans une sortie de procédé, la composition compte ; ailleurs, les résultats de l'équipement suffisent
    if (!o.id.startsWith(`${n.id}|r|`) && !(n.type === 'product' && o.id.includes('|x.'))) continue;
    if (!lb.some((x) => x.id === o.id)) continue;
    const x = read(a, ra, o.id), y = read(b, rb, o.id), va = show(x, o.dim), vb = show(y, o.dim), changed = va !== vb;
    results.push({ unit: title(n, m), label: o.label, a: va, b: vb, delta: changed ? gap(x, y, o.dim) : '', changed });
  }
  return { settings: settings(a, b), structure: structure(a, b), results, shared: both.length };
}
