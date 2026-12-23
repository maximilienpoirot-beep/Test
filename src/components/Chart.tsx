import { useState } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Dim, Profile } from '../engine/schema';
import { fmt, toUi, unitOf } from '../ui/units';

/** Palette catégorielle validée (ordre fixe) ; un fluide chaud est orange, un froid bleu, partout. */
export const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
const colorOf = (name: string, i: number, all: string[]) => {
  if (all.some((n) => /chaud/i.test(n))) return /chaud/i.test(name) ? SERIES[1] : /froid/i.test(name) ? SERIES[0] : SERIES[i];
  return SERIES[i];
};
const axis = (label: string, d: Dim) => (unitOf(d) ? `${label} (${unitOf(d)})` : label);

export function Chart({ p, mark }: { p: Profile; mark?: { x: number; label: string } }) {
  const [table, setTable] = useState(false);
  const series = p.series.slice(0, 8), names = series.map((s) => s.name);
  const data = p.x.map((x, i) => ({ x: toUi(x, p.xDim), ...Object.fromEntries(series.map((s, k) => [`y${k}`, toUi(s.y[i], p.yDim)])) }));
  const step = Math.max(1, Math.ceil(data.length / 25));
  return (
    <figure className="chart">
      <figcaption><span>{p.title}</span><button type="button" className="link" onClick={() => setTable(!table)}>{table ? 'Voir la courbe' : 'Voir les valeurs'}</button></figcaption>
      {table ? (
        <div className="chart-table"><table><thead><tr><th>{axis(p.xLabel, p.xDim)}</th>{names.map((n) => <th key={n}>{n}{unitOf(p.yDim) && ` (${unitOf(p.yDim)})`}</th>)}</tr></thead>
          <tbody>{data.filter((_, i) => i % step === 0 || i === data.length - 1).map((r, i) => <tr key={i}>{Object.values(r).map((v, k) => <td key={k}>{fmt(v, 4)}</td>)}</tr>)}</tbody></table></div>
      ) : (
        <ResponsiveContainer width="100%" height={210}>
          <LineChart data={data} margin={{ top: 8, right: 14, bottom: 18, left: 4 }}>
            <CartesianGrid stroke="#e6ecf1" vertical={false} />
            <XAxis dataKey="x" type="number" domain={['dataMin', 'dataMax']} tickFormatter={(v: number) => fmt(v)} tick={{ fontSize: 11, fill: '#5a6b7a' }} stroke="#c3ced8" label={{ value: axis(p.xLabel, p.xDim), position: 'insideBottom', offset: -10, fontSize: 11, fill: '#5a6b7a' }} />
            <YAxis domain={['auto', 'auto']} width={50} tickFormatter={(v: number) => fmt(v)} tick={{ fontSize: 11, fill: '#5a6b7a' }} stroke="#c3ced8" label={{ value: axis(p.yLabel, p.yDim), angle: -90, position: 'insideLeft', offset: 6, fontSize: 11, fill: '#5a6b7a', style: { textAnchor: 'middle' } }} />
            <Tooltip isAnimationActive={false} formatter={(v) => fmt(Number(v), 4)} labelFormatter={(v) => `${p.xLabel} : ${fmt(Number(v), 4)} ${unitOf(p.xDim)}`} contentStyle={{ fontSize: 12, borderRadius: 6, borderColor: '#c3ced8' }} itemStyle={{ color: '#12212f' }} />
            {series.length > 1 && <Legend verticalAlign="top" height={26} iconType="plainline" formatter={(v: string) => <span style={{ color: '#12212f', fontSize: 12 }}>{v}</span>} />}
            {mark && <ReferenceLine x={toUi(mark.x, p.xDim)} stroke="#5a6b7a" strokeWidth={1.5} strokeDasharray="6 4" label={{ value: mark.label, fontSize: 11, fill: '#5a6b7a', position: mark.x < (p.x[0] + p.x[p.x.length - 1]) / 2 ? 'insideTopLeft' : 'insideTopRight' }} />}
            {series.map((s, i) => <Line key={s.name} dataKey={`y${i}`} name={s.name} stroke={colorOf(s.name, i, names)} strokeWidth={2} dot={data.length <= 12 ? { r: 4, strokeWidth: 2, stroke: '#fff', fill: colorOf(s.name, i, names) } : false} activeDot={{ r: 5, stroke: '#fff', strokeWidth: 2 }} isAnimationActive={false} />)}
          </LineChart>
        </ResponsiveContainer>
      )}
    </figure>
  );
}
