import { memo } from 'react';
import { BaseEdge, EdgeLabelRenderer, getSmoothStepPath, type EdgeProps } from '@xyflow/react';
import { useApp } from '../../store';
import { thermalCss } from '../../ui/thermal';
import { show } from '../../ui/units';

export const StreamEdge = memo(function StreamEdge(p: EdgeProps) {
  const s = useApp((a) => a.result?.streams[p.id]), range = useApp((a) => a.range), sel = useApp((a) => a.selected?.kind === 'edge' && a.selected.id === p.id), select = useApp((a) => a.select);
  const mMax = useApp((a) => (a.result ? Math.max(1e-9, ...Object.values(a.result.streams).map((x) => x.m)) : 1));
  const [d, x, y] = getSmoothStepPath({ sourceX: p.sourceX, sourceY: p.sourceY, targetX: p.targetX, targetY: p.targetY, sourcePosition: p.sourcePosition, targetPosition: p.targetPosition, borderRadius: 6 });
  const on = !!s && s.m > 0, w = on ? 2 + 3 * Math.sqrt(s.m / mMax) : 1.5;
  return (
    <>
      {sel && <path d={d} fill="none" stroke="#12212f" strokeOpacity={0.18} strokeWidth={w + 8} />}
      {/* Trait interrompu : courant majoritairement gazeux */}
      <BaseEdge id={p.id} path={d} style={{ stroke: on ? thermalCss(s.T, range) : '#b8c4cf', strokeWidth: w, strokeDasharray: on && s.beta > 0.5 ? '9 4' : undefined }} interactionWidth={18} />
      <EdgeLabelRenderer>
        <button type="button" className={`stream-label nodrag nopan ${sel ? 'sel' : ''}`} style={{ transform: `translate(-50%,-50%) translate(${x}px,${y}px)` }} onClick={() => select({ kind: 'edge', id: p.id })}>
          {on ? show(s.T, 'temperature') : 'à l\'arrêt'}
        </button>
      </EdgeLabelRenderer>
    </>
  );
});
