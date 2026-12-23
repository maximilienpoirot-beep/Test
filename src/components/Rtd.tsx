/** Distribution des temps de séjour : courbes E(t) et F(t), moments, comparaison entre équipements. */
import type { Profile, RtdResult } from '../engine/schema';
import { interp } from '../engine/numerics';
import { useApp } from '../store';
import { fmt, show } from '../ui/units';
import { Chart } from './Chart';

const at = (r: RtdResult, k: 'E' | 'F', t: number) => (t > r.t[r.t.length - 1] ? (k === 'F' ? 1 : 0) : interp(t, r.t, r[k]));

export function RtdPanel({ r }: { r: RtdResult }) {
  const tInj = useApp((s) => s.dyn?.tInj ?? null), time = useApp((s) => s.result?.time), N = (r.tMean * r.tMean) / r.variance, now = tInj !== null && time !== undefined ? time - tInj : null, end = r.t[r.t.length - 1];
  const mark = now !== null && now <= end ? { x: now, label: 'maintenant' } : { x: r.tau, label: 'τ = V/Q' };
  const p = (key: 'E' | 'F'): Profile => ({ key, title: key === 'E' ? 'Réponse à une impulsion, E(t)' : 'Réponse à un échelon, F(t)', xLabel: 'Temps', xDim: end > 600 ? 'duree' : 'temps', x: r.t, yLabel: key, yDim: key === 'E' ? (end > 600 ? 'parMinute' : 'parSeconde') : 'fraction', series: [{ name: 'Équipement', y: r[key] }, { name: 'Cuve agitée idéale', y: r.t.map((t) => (key === 'E' ? Math.exp(-t / r.tau) / r.tau : 1 - Math.exp(-t / r.tau))) }] });
  return (
    <>
      <Chart p={p('E')} mark={mark} /><Chart p={p('F')} mark={mark} />
      <dl className="metrics">
        <div><dt>Temps de séjour moyen</dt><dd>{show(r.tMean, 'temps')}</dd></div><div><dt>Temps de passage V/Q</dt><dd>{show(r.tau, 'temps')}</dd></div>
        <div><dt>Variance réduite σ²/t²</dt><dd>{fmt(1 / N)}</dd></div><div><dt>Nombre de cuves équivalent</dt><dd>{fmt(N)}</dd></div><div><dt>Aire sous E(t)</dt><dd>{fmt(r.area, 4)}</dd></div>
      </dl>
    </>
  );
}
/** Courbes réduites superposées, quand plusieurs équipements répondent au traceur */
export function RtdCompare() {
  const rtd = useApp((s) => s.rtd), nodes = useApp((s) => s.fs.nodes);
  if (!rtd?.length) return null;
  const list = rtd.slice(0, 4), th = Array.from({ length: 241 }, (_, i) => i / 80);
  const p: Profile = { key: 'rtd', title: 'Réponse au traceur, en temps réduit', xLabel: 't/τ', xDim: 'none', x: th, yLabel: 'τ·E', yDim: 'none', series: list.map((r) => ({ name: nodes.find((n) => n.id === r.nodeId)?.name ?? r.nodeId, y: th.map((q) => r.tau * at(r, 'E', q * r.tau)) })) };
  return <><h3>Distribution des temps de séjour</h3><Chart p={p} /><p className="muted small">Sélectionnez un équipement pour voir ses courbes E(t) et F(t).</p></>;
}
