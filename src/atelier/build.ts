/** Construction d'un procédé : opérations pures sur un brouillon de Flowsheet, communes à l'atelier et au store. */
import { compound } from '../engine/compounds';
import { buildPlan } from '../engine/graph';
import { RX_LIB } from '../engine/reactions';
import type { Flowsheet, Params, ProcessEdge, ProcessNode, UnitType } from '../engine/schema';
import { unitModel } from '../engine/units';
import type { PortSpec } from '../engine/units/base';

export const freshId = (used: string[], prefix: string) => { let i = 1; while (used.includes(`${prefix}${i}`)) i++; return `${prefix}${i}`; };
export const nodeOf = (fs: Flowsheet, id: string): ProcessNode | undefined => fs.nodes.find((n) => n.id === id);
export const ports = (n: ProcessNode, dir: 'in' | 'out'): PortSpec[] => unitModel(n.type).ports.filter((p) => p.dir === dir);
const at = (fs: Flowsheet, id: string, port: string, dir: 'in' | 'out') => fs.edges.find((e) => (dir === 'in' ? e.target === id && e.targetPort === port : e.source === id && e.sourcePort === port));
export const freePorts = (fs: Flowsheet, n: ProcessNode, dir: 'in' | 'out') => ports(n, dir).filter((p) => !at(fs, n.id, p.id, dir));
/** Entrée à relier en priorité : la première obligatoire encore libre, sinon la première libre */
export const nextInlet = (fs: Flowsheet, n: ProcessNode) => { const f = freePorts(fs, n, 'in'); return f.find((p) => p.required) ?? f[0]; };

/** Espace entre deux équipements du schéma, assez large pour lire les étiquettes */
export const STEP = { x: 230, y: 150 } as const;

export function newNode(d: Flowsheet, type: UnitType, x: number, y: number, params: Params = {}, name?: string): ProcessNode {
  const m = unitModel(type), n: ProcessNode = {
    id: freshId(d.nodes.map((q) => q.id), type.slice(0, 2)), type, position: { x, y },
    name: name ?? `${m.label} ${d.nodes.filter((q) => q.type === type).length + 1}`,
    // Une nouvelle alimentation utilise un composé déjà présent dans le procédé
    params: type === 'feed' && !params.flows ? { ...params, flows: d.compounds[0] ? { [d.compounds[0].id]: 10 } : {} } : params,
  };
  d.nodes.push(n);
  return n;
}

/** Un port n'accepte qu'une liaison : la nouvelle remplace l'ancienne */
export function link(d: Flowsheet, e: Omit<ProcessEdge, 'id'>) {
  d.edges = d.edges.filter((x) => !(x.target === e.target && x.targetPort === e.targetPort) && !(x.source === e.source && x.sourcePort === e.sourcePort));
  d.edges.push({ ...e, id: freshId(d.edges.map((x) => x.id), 'c') });
}

/** Première place libre à droite d'un point, en descendant */
function spot(d: Flowsheet, x: number, y: number) {
  while (d.nodes.some((n) => Math.abs(n.position.x - x) < 150 && Math.abs(n.position.y - y) < 120)) y += STEP.y;
  return { x, y };
}

/** Ajoute un équipement après `id` et le relie au port de sortie choisi (par défaut, le premier libre) */
export function addAfter(d: Flowsheet, id: string, type: UnitType, port?: string): string | null {
  const n = nodeOf(d, id), out = n && freePorts(d, n, 'out').find((p) => !port || p.id === port);
  if (!n || !out || !unitModel(type).ports.some((p) => p.dir === 'in')) return null;
  const outs = ports(n, 'out'), k = outs.findIndex((p) => p.id === out.id), p = spot(d, n.position.x + STEP.x, n.position.y + (k - (outs.length - 1) / 2) * STEP.y), m = newNode(d, type, p.x, p.y);
  link(d, { source: id, sourcePort: out.id, target: m.id, targetPort: nextInlet(d, m)!.id });
  return m.id;
}

/** Insère un équipement sur une liaison existante, en poussant l'aval vers la droite si la place manque */
export function insertOn(d: Flowsheet, edgeId: string, type: UnitType): string | null {
  const e = d.edges.find((x) => x.id === edgeId), a = e && nodeOf(d, e.source), b = e && nodeOf(d, e.target), m = unitModel(type);
  const out = m.ports.find((p) => p.dir === 'out');
  if (!e || !a || !b || !out || !m.ports.some((p) => p.dir === 'in')) return null;
  const forward = b.position.x > a.position.x, gap = b.position.x - a.position.x, need = 2 * STEP.x - 60 - gap;
  if (forward && need > 0) { const from = b.position.x; for (const n of d.nodes) if (n.id !== a.id && n.position.x >= from - 1) n.position.x += need; }
  const n = newNode(d, type, Math.round((a.position.x + b.position.x) / 2), Math.round((a.position.y + b.position.y) / 2));
  const { target, targetPort } = e;
  link(d, { source: a.id, sourcePort: e.sourcePort, target: n.id, targetPort: nextInlet(d, n)!.id });
  link(d, { source: n.id, sourcePort: out.id, target, targetPort });
  return n.id;
}

/** Relie une sortie à une entrée. Si l'entrée est déjà alimentée, un mélangeur réunit les deux courants. */
export function join(d: Flowsheet, source: string, sourcePort: string, target: string, targetPort: string): { mixer: string | null } {
  const old = at(d, target, targetPort, 'in');
  if (!old || old.source === source) { link(d, { source, sourcePort, target, targetPort }); return { mixer: null }; }
  const up = nodeOf(d, old.source), free = up?.type === 'mixer' ? freePorts(d, up, 'in')[0] : undefined;
  // Un mélangeur déjà en place, avec une entrée libre, sert de point de jonction
  if (up && free && up.id !== source) { link(d, { source, sourcePort, target: up.id, targetPort: free.id }); return { mixer: up.id }; }
  const m = insertOn(d, old.id, 'mixer');
  if (m) link(d, { source, sourcePort, target: m, targetPort: 'in2' });
  return { mixer: m };
}

/** Termine chaque sortie libre par une sortie du procédé */
export function closeOutlets(d: Flowsheet) {
  for (const n of [...d.nodes]) if (n.type !== 'feed') for (const p of freePorts(d, n, 'out')) {
    const id = addAfter(d, n.id, 'product', p.id), s = id && nodeOf(d, id);
    if (s) s.name = ports(n, 'out').length > 1 ? p.label : 'Produit';
  }
}

/** Réaction type ajoutée avec les composés qui lui manquent */
export function addReaction(d: Pick<Flowsheet, 'compounds' | 'reactions'>, id: string) {
  const l = RX_LIB[id];
  if (!l || d.reactions.some((r) => r.id === id)) return;
  const need = Object.keys(l.stoich).concat(l.kinetics.type === 'polymerisation' ? [l.kinetics.initiator] : []).filter((c) => !d.compounds.some((x) => x.id === c));
  d.compounds.push(...need.map(compound)); d.reactions.push(structuredClone(l));
}

/** Range le schéma de gauche à droite dans l'ordre de calcul ; les recyclages ne comptent pas. */
export function arrange(d: Flowsheet) {
  if (!d.nodes.length) return;
  const { order, tears } = buildPlan(d.nodes, d.edges), cut = new Set(tears.map((e) => e.id)), fwd = d.edges.filter((e) => !cut.has(e.id)), col = new Map<string, number>(d.nodes.map((n) => [n.id, 0]));
  for (const id of order) for (const e of fwd) if (e.source === id) col.set(e.target, Math.max(col.get(e.target)!, col.get(id)! + 1));
  // Une alimentation se place juste avant l'équipement qu'elle nourrit
  for (const n of d.nodes) if (n.type === 'feed') { const t = fwd.filter((e) => e.source === n.id).map((e) => col.get(e.target)! - 1); if (t.length) col.set(n.id, Math.max(0, Math.min(...t))); }
  const y = new Map<string, number>(), cols = Math.max(...col.values());
  for (let c = 0; c <= cols; c++) {
    const list = d.nodes.filter((n) => col.get(n.id) === c).map((n, i) => {
      const up = fwd.filter((e) => e.target === n.id && y.has(e.source)).map((e) => { const s = nodeOf(d, e.source)!, o = ports(s, 'out'); return y.get(e.source)! + (o.findIndex((p) => p.id === e.sourcePort) - (o.length - 1) / 2) * STEP.y; });
      return { n, want: up.length ? up.reduce((a, b) => a + b, 0) / up.length : null, i };
    }).sort((a, b) => (a.want ?? 1e9) - (b.want ?? 1e9) || a.i - b.i);
    let last = -Infinity;
    for (const q of list) { const v = Math.max(q.want ?? (last === -Infinity ? 0 : last + STEP.y), last + STEP.y); y.set(q.n.id, v); last = v; }
    // Une première colonne d'alimentations est centrée sur zéro
    if (c === 0) { const mid = last / 2; for (const q of list) y.set(q.n.id, y.get(q.n.id)! - mid); }
  }
  for (const n of d.nodes) n.position = { x: col.get(n.id)! * STEP.x, y: Math.round(y.get(n.id)!) };
}
