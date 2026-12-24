import { useEffect, useMemo } from 'react';
import { Download, X } from 'lucide-react';
import type { Flowsheet, Profile } from '../../engine/schema';
import { outputs, read, usable, type Output } from '../../study/outputs';
import { valueOf, type Target } from '../../study/params';
import { zones, type Point } from '../../study/sweep';
import { useApp } from '../../store';
import { fileName, saveFile } from '../../store/cloud';
import { POINTS, signature, useStudy } from '../../store/study';
import { show, toUi, unitOf } from '../../ui/units';
import { Chart } from '../Chart';
import { OutputSelect, RangeFields, TargetPicker } from './Setup';

/** Une alerte vaut jusqu'à mi-chemin du calcul voisin */
const widen = (points: Point[], z: { from: number; to: number }) => { const xs = points.map((p) => p.x), i = xs.indexOf(z.from), j = xs.indexOf(z.to); return { from: i > 0 ? (xs[i - 1] + xs[i]) / 2 : xs[i], to: j < xs.length - 1 ? (xs[j] + xs[j + 1]) / 2 : xs[j] }; };
export const curve = (fs: Flowsheet, points: Point[], o: Output, t: Target, node: string): Profile => ({ key: o.id, title: `${o.unit} · ${o.label}`, xLabel: `${t.label}, ${node}`, xDim: t.dim, x: points.map((p) => p.x), yLabel: '', yDim: o.dim, series: [{ name: o.label, y: points.map((p) => read(fs, p.r, o.id)) }] });
const flat = (y: number[]) => { const v = y.filter(Number.isFinite); return v.length > 1 && Math.max(...v) - Math.min(...v) <= 1e-7 * Math.max(...v.map(Math.abs)); };
/** Tableur français : point-virgule, virgule décimale */
const cell = (v: number) => (Number.isFinite(v) ? String(Number(v.toPrecision(8))).replace('.', ',') : '');
const head = (l: string, d: Output['dim']) => `"${(unitOf(d) ? `${l} (${unitOf(d)})` : l).replace(/"/g, '""')}"`;

export function SweepTab({ fs, t }: { fs: Flowsheet; t: Target }) {
  const { base, nodeId, key, range, count, outs, points, total, running, at, setCount, setOuts, setAt, run, stop, use } = useStudy(), node = fs.nodes.find((n) => n.id === nodeId)!;
  const list = useMemo(() => (base ? outputs(base.fs, base.r) : []), [base]), chosen = outs.flatMap((id) => list.find((o) => o.id === id) ?? []), sig = useMemo(() => signature(fs, nodeId, key), [fs, nodeId, key]);
  // Les courbes suivent les choix et le procédé ; changer la valeur du réglage étudié ne change pas la courbe
  useEffect(() => { void run(); return stop; }, [sig, range, count, run, stop]);
  const now = valueOf(node, t), done = !running && points.length > 0, failed = points.filter((p) => !usable(p.r)), why = failed[0]?.r.alerts.find((a) => a.level === 'critique')?.message, z = done ? zones(points.filter((p) => usable(p.r))) : [], p = at !== null ? points[at] : undefined;
  const save = async () => {
    const rows = [[head(`${node.name} : ${t.label}`, t.dim), ...chosen.map((o) => head(`${o.unit} : ${o.label}`, o.dim))], ...points.map((q) => [cell(toUi(q.x, t.dim)), ...chosen.map((o) => cell(toUi(read(fs, q.r, o.id), o.dim)))])];
    const err = await saveFile(fileName(`${fs.name} ${t.label}`, 'csv'), `\ufeff${rows.map((r) => r.join(';')).join('\r\n')}`);
    if (err) useApp.getState().setNotice({ text: err, error: true });
  };
  return (
    <div className="split">
      <div className="side study-side">
        <TargetPicker fs={fs} t={t} />
        {range && <RangeFields t={t} r={range} />}
        <label className="field">Nombre de calculs<select value={count} onChange={(e) => setCount(Number(e.target.value))}>{POINTS.map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
        <h3>Grandeurs tracées</h3>
        <ul className="have col">{chosen.map((o) => <li key={o.id}><span className="grow">{o.label}<small>{o.unit}</small></span><button type="button" aria-label={`Retirer ${o.label}`} onClick={() => setOuts(outs.filter((x) => x !== o.id))}><X size={15} /></button></li>)}</ul>
        {chosen.length < 4 && <OutputSelect label="Ajouter une grandeur" empty="Ajouter une grandeur…" value="" list={list.filter((o) => !outs.includes(o.id))} onChange={(id) => setOuts([...outs, id])} />}
      </div>
      <div className="detail">
        {running && <p className="muted" role="status">Calcul {points.length} sur {total}…</p>}
        {!chosen.length && <p className="muted">Ajoutez une grandeur à suivre.</p>}
        {points.length > 1 && chosen.map((o) => {
          const c = curve(fs, points, o, t, node.name), y = c.series[0].y, lost = y.filter((v) => !Number.isFinite(v)).length - failed.length;
          return <div key={o.id}>{done && flat(y) ? <p className="note"><b>{c.title}</b> ne dépend pas de ce réglage : {show(y.find(Number.isFinite) ?? NaN, o.dim)} sur toute la plage.</p>
            : <Chart p={c} mark={now >= points[0].x && now <= points[points.length - 1].x ? { x: now, label: 'actuel' } : undefined} pick={p?.x} bands={z.map((q) => widen(points, q))} />}
            {done && lost > 0 && <p className="note attention">La courbe est coupée sur {lost} point{lost > 1 ? 's' : ''} : cette grandeur n'y existe pas, ou le réactif limitant n'est plus le même.</p>}</div>;
        })}
        {done && failed.length > 0 && <p className="note attention">{failed.length} calcul{failed.length > 1 ? 's' : ''} sur {points.length} n'{failed.length > 1 ? 'ont' : 'a'} pas abouti (le premier à {show(failed[0].x, t.dim)}) : la courbe y est coupée.{why && ` ${why}`}</p>}
        {z.slice(0, 4).map((q) => <p key={`${q.nodeId}${q.code}${q.from}`} className="note critique">{q.from === q.to ? `À ${show(q.from, t.dim)}` : `De ${show(q.from, t.dim)} à ${show(q.to, t.dim)}`} : {q.message}</p>)}
        {done && <div className="examine">
          <label htmlFor="study-at">Examiner une valeur : <b>{p ? show(p.x, t.dim) : 'faites glisser le curseur'}</b></label>
          <input id="study-at" type="range" min={0} max={points.length - 1} step={1} value={at ?? points.reduce((a, q, i) => (Math.abs(q.x - now) < Math.abs(points[a].x - now) ? i : a), 0)} aria-valuetext={p ? show(p.x, t.dim) : undefined} onChange={(e) => setAt(Number(e.target.value))} />
          {p && <dl className="metrics">{chosen.map((o) => <div key={o.id}><dt>{o.unit} · {o.label}</dt><dd>{show(read(fs, p.r, o.id), o.dim)}</dd></div>)}</dl>}
          <div className="two">{p && <button type="button" className="btn go" onClick={() => use(p.x)}>Régler à {show(p.x, t.dim)}</button>}<button type="button" className="btn" onClick={() => void save()}><Download size={16} />Exporter pour un tableur</button></div>
        </div>}
      </div>
    </div>
  );
}
