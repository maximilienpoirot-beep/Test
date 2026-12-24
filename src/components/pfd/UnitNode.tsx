import { memo } from 'react';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import type { UnitType } from '../../engine/schema';
import { freePorts, nodeOf } from '../../atelier/build';
import { unitModel } from '../../engine/units';
import { useApp } from '../../store';
import { useAtelier } from '../../store/atelier';
import { thermalCss } from '../../ui/thermal';
import { show } from '../../ui/units';
import { Glyph } from '../Glyph';

export type UnitNodeType = Node<{ unit: UnitType; name: string }, 'unit'>;
const KEYS = ['X', 'Q', 'beta', 'T', 'Pa', 'm', 'p', 'eta', 'xD'];

/** Toucher une sortie libre commence une liaison : il reste à toucher l'équipement suivant */
function startLink(id: string, port: string): boolean {
  const { fs, select } = useApp.getState(), a = useAtelier.getState(), n = nodeOf(fs, id);
  if (a.linking || !n || !freePorts(fs, n, 'out').some((p) => p.id === port)) return false;
  select({ kind: 'node', id }); a.setLinking({ id, port }); return true;
}

export const UnitNode = memo(function UnitNode({ id, data }: NodeProps<UnitNodeType>) {
  const model = unitModel(data.unit), res = useApp((s) => s.result?.nodes[id]), range = useApp((s) => s.range), sel = useApp((s) => s.selected?.kind === 'node' && s.selected.id === id);
  const link = useAtelier((s) => (!s.linking ? '' : s.linking.id === id ? 'from' : model.ports.some((p) => p.dir === 'in') ? '' : 'none'));
  const ins = model.ports.filter((p) => p.dir === 'in'), outs = model.ports.filter((p) => p.dir === 'out');
  const T = res?.visual.T, tMean = T?.length ? T.reduce((a, b) => a + b, 0) / T.length : null, idle = res?.alerts.some((a) => a.code === 'ARRET');
  const level = res?.alerts.some((a) => a.level === 'critique') ? 'critique' : res?.alerts.some((a) => a.level === 'attention') ? 'attention' : '';
  const met = KEYS.map((k) => res?.metrics.find((m) => m.key === k)).find(Boolean);
  const h = Math.max(74, Math.max(ins.length, outs.length) * 24 + 10);
  const port = (p: (typeof ins)[number], i: number, n: number) => (
    <Handle key={p.id} id={p.id} type={p.dir === 'in' ? 'target' : 'source'} position={p.dir === 'in' ? Position.Left : Position.Right} style={{ top: (h * (i + 1)) / (n + 1) }} className="port" title={p.label}
      onClick={(e) => { if (p.dir === 'out' && startLink(id, p.id)) e.stopPropagation(); }}>
      {n > 1 && <span className={`port-label ${p.dir}`}>{p.label}</span>}
    </Handle>
  );
  return (
    <div className={`unit-node ${sel ? 'sel' : ''} ${link} ${level}`}>
      <div className="glyph" style={{ height: h }}>
        {ins.map((p, i) => port(p, i, ins.length))}
        <Glyph type={data.unit} size={62} fill={tMean && !idle ? thermalCss(tMean, range) : '#e8eef4'} />
        {outs.map((p, i) => port(p, i, outs.length))}
      </div>
      <div className="tag">{data.name}</div>
      {!idle && tMean !== null && <div className="read">{show(tMean, 'temperature')}{met && met.key !== 'T' ? ` · ${met.key === 'X' ? 'X ' : ''}${show(met.value, met.dim)}` : ''}</div>}
      {level && <span className="flag" aria-label={level === 'critique' ? 'Alerte critique' : 'Attention'}>!</span>}
    </div>
  );
});
