import type { ComponentSpec, Flowsheet, Params, ProcessEdge, ReactionSpec, SimulationResult, UnitType } from '../schema';
import { customCompound } from '../compounds';

type NodeDef = [string, UnitType, Params?];
/** Liaisons au format « noeud.port>noeud.port » */
export function sheet(compounds: ComponentSpec[], reactions: ReactionSpec[], nodes: NodeDef[], links: string[]): Flowsheet {
  const edges: ProcessEdge[] = links.map((l, i) => {
    const [a, b] = l.split('>').map((s) => s.split('.'));
    return { id: `e${i}`, source: a[0], sourcePort: a[1], target: b[0], targetPort: b[1] };
  });
  return { version: 1, name: 'test', description: '', thermo: 'ideal', compounds, reactions, nodes: nodes.map(([id, type, params]) => ({ id, type, name: id, position: { x: 0, y: 0 }, params: params ?? {} })), edges };
}
export const power = (id: string, stoich: Record<string, number>, k0: number, orders: Record<string, number>, o: { Ea?: number; dHr?: number; phase?: 'L' | 'G'; Keq?: number } = {}): ReactionSpec => ({
  id, name: id, stoich, dHr: o.dHr ?? 0, phase: o.phase ?? 'L',
  kinetics: { type: 'puissance', k0, Ea: o.Ea ?? 0, orders, ...(o.Keq ? { reversible: { Keq: o.Keq, Tref: 298.15 } } : {}) },
});
export const gasComp = (id: string, formula: string) => customCompound(id, id, { formula, kind: 'gaz', cpGas: [30, 0, 0, 0], cpLiq: [30, 0, 0, 0], henry: { H298: 1e9, dHsol: 0 } });
export const flowOf = (r: SimulationResult, edge: string, id: string) => r.streams[edge].n[r.compIds.indexOf(id)];
export const metric = (r: SimulationResult, node: string, key: string) => r.nodes[node].metrics.find((m) => m.key === key)?.value ?? NaN;
