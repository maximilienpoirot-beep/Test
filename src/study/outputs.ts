/** Grandeurs calculées que l'on peut suivre : résultats des équipements et état de leurs courants de sortie. */
import type { Dim, Flowsheet, SimulationResult, StreamState } from '../engine/schema';
import { unitModel } from '../engine/units';

/** `id` contient le libellé du résultat : une conversion rapportée à un autre réactif n'est plus la même grandeur */
export interface Output { id: string; nodeId: string; unit: string; label: string; dim: Dim }

const NUMERIC = /^(ERREUR|NON_CONVERGE|.+_NC)$/;
/** Faux si une partie du calcul n'a pas abouti : ses chiffres ne doivent être ni tracés ni comparés */
export const usable = (r: SimulationResult) => r.converged && !r.alerts.some((a) => NUMERIC.test(a.code));

const total = (s: StreamState) => s.n.reduce((a, b) => a + b, 0);
const STATE: [string, string, Dim, (s: StreamState) => number][] = [
  ['T', 'Température', 'temperature', (s) => s.T], ['P', 'Pression', 'pression', (s) => s.P], ['m', 'Débit massique', 'debitMasse', (s) => s.m], ['n', 'Débit molaire', 'debitMol', total], ['beta', 'Fraction vapeur', 'fraction', (s) => s.beta],
];
/** Courants suivis d'un équipement : ses sorties, ou l'entrée d'une sortie de procédé */
function ports(fs: Flowsheet, r: SimulationResult, nodeId: string): { id: string; label: string; s: StreamState }[] {
  const n = fs.nodes.find((x) => x.id === nodeId);
  if (!n || n.type === 'feed') return [];
  if (n.type === 'product') { const e = fs.edges.find((x) => x.target === nodeId), s = e && r.streams[e.id]; return s ? [{ id: 'in', label: '', s }] : []; }
  const outs = unitModel(n.type).ports.filter((p) => p.dir === 'out');
  return outs.flatMap((p) => { const s = r.nodes[nodeId]?.outlets[p.id]; return s ? [{ id: p.id, label: outs.length > 1 ? p.label : 'Sortie', s }] : []; });
}
export function outputs(fs: Flowsheet, r: SimulationResult): Output[] {
  return fs.nodes.filter((n) => n.type !== 'feed').flatMap((n) => {
    const base = { nodeId: n.id, unit: n.name }, list: Output[] = (r.nodes[n.id]?.metrics ?? []).map((m) => ({ ...base, id: `${n.id}|r|${m.key}|${m.label}`, label: m.label, dim: m.dim }));
    for (const p of ports(fs, r, n.id)) {
      if (!(p.s.m > 0)) continue;
      const pre = p.label && `${p.label} : `, low = (t: string) => (pre ? t[0].toLowerCase() + t.slice(1) : t);
      for (const [k, label, dim] of STATE) if (!(n.type === 'product' && (k === 'T' || k === 'm'))) list.push({ ...base, id: `${n.id}|${p.id}|${k}`, label: pre + low(label), dim });
      r.compIds.forEach((c, i) => {
        if (!(p.s.n[i] > 0)) return;
        const name = fs.compounds.find((x) => x.id === c)?.name ?? c;
        list.push({ ...base, id: `${n.id}|${p.id}|x.${c}`, label: `${pre}${low('Teneur en')} ${name}`, dim: 'fraction' }, { ...base, id: `${n.id}|${p.id}|n.${c}`, label: `${pre}${low('Débit de')} ${name}`, dim: 'debitMol' });
      });
    }
    return list;
  });
}
/** Valeur en SI ; NaN si la grandeur n'existe pas dans ce résultat ou si le calcul n'a pas abouti */
export function read(fs: Flowsheet, r: SimulationResult | null, id: string): number {
  if (!r || !usable(r)) return NaN;
  const [nodeId, port, key, ...label] = id.split('|');
  if (port === 'r') return r.nodes[nodeId]?.metrics.find((m) => m.key === key && m.label === label.join('|'))?.value ?? NaN;
  const s = ports(fs, r, nodeId).find((p) => p.id === port)?.s;
  if (!s) return NaN;
  const n = total(s), dot = key.indexOf('.');
  if (dot > 0) { const i = r.compIds.indexOf(key.slice(dot + 1)), q = i < 0 ? 0 : s.n[i]; return key[0] === 'n' ? q : n > 0 ? q / n : NaN; }
  // Un courant nul n'a ni température ni composition
  return n > 0 || key === 'm' || key === 'n' ? (STATE.find(([k]) => k === key)?.[3](s) ?? NaN) : NaN;
}
