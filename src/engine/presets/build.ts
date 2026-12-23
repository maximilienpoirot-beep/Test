import type { Flowsheet, Params, ProcessEdge, ProcessNode, UnitType } from '../schema';
import { compounds } from '../compounds';
import { reactionsOf } from '../reactions';

export interface Preset { id: string; level: number; title: string; goal: string; tryThis: string[]; flowsheet: Flowsheet }
type N = [id: string, type: UnitType, name: string, x: number, y: number, params?: Params];

export function preset(id: string, level: number, title: string, goal: string, tryThis: string[], comps: string[], rx: string[], nodes: N[], links: string[]): Preset {
  const ns: ProcessNode[] = nodes.map(([nid, type, name, x, y, params]) => ({ id: nid, type, name, position: { x, y }, params: params ?? {} }));
  const edges: ProcessEdge[] = links.map((l, i) => {
    const [a, b] = l.split('>').map((s) => s.trim().split('.'));
    return { id: `c${i + 1}`, source: a[0], sourcePort: a[1], target: b[0], targetPort: b[1] };
  });
  return { id, level, title, goal, tryThis, flowsheet: { version: 1, name: title, description: goal, thermo: 'ideal', compounds: compounds(...comps), reactions: reactionsOf(...rx), nodes: ns, edges } };
}
