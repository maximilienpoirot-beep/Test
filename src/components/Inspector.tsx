import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { ProcessNode, StreamState } from '../engine/schema';
import { unitModel } from '../engine/units';
import { compName, useApp } from '../store';
import { PRESETS } from '../engine/presets';
import { fmt, show } from '../ui/units';
import { Chart } from './Chart';
import { RtdCompare, RtdPanel } from './Rtd';
import { historyProfiles } from '../store/history';
import { Glyph } from './Glyph';
import { ParamForm } from './ParamForm';
import { TextField } from './Fields';

const phase = (s: StreamState) => (s.beta <= 0 ? 'Liquide' : s.beta >= 1 ? 'Gaz' : `Diphasique, ${fmt(100 * s.beta)} % vapeur`);

export function StreamTable({ list }: { list: { name: string; s: StreamState }[] }) {
  const fs = useApp((a) => a.fs), ids = useApp((a) => a.result?.compIds ?? []);
  const tot = (s: StreamState) => s.n.reduce((a, b) => a + b, 0);
  const rows: [string, (s: StreamState) => string][] = [
    ['Température', (s) => show(s.T, 'temperature')], ['Pression', (s) => show(s.P, 'pression')], ['Phase', phase], ['Débit molaire', (s) => show(tot(s), 'debitMol')],
    ['Débit massique', (s) => show(s.m, 'debitMasse')], ['Débit volumique', (s) => show(s.QL + s.QV, 'debitVol')], ['Enthalpie (réf. 25 °C)', (s) => show(s.H, 'puissance')],
  ];
  const present = ids.map((id, i) => ({ id, i })).filter(({ i }) => list.some((l) => l.s.n[i] > 1e-12 * tot(l.s)));
  return (
    <div className="scroll-x"><table className="streams">
      <thead><tr><th />{list.map((l) => <th key={l.name}>{l.name}</th>)}</tr></thead>
      <tbody>
        {rows.map(([k, f]) => <tr key={k}><th>{k}</th>{list.map((l) => <td key={l.name}>{l.s.m > 0 ? f(l.s) : 'nul'}</td>)}</tr>)}
        <tr className="sub"><th>Fractions molaires</th>{list.map((l) => <td key={l.name} />)}</tr>
        {present.map(({ id, i }) => <tr key={id}><th>{compName(fs, id)}</th>{list.map((l) => <td key={l.name}>{tot(l.s) > 0 ? `${fmt((100 * l.s.n[i]) / tot(l.s))} %` : ''}</td>)}</tr>)}
      </tbody>
    </table></div>
  );
}

const TABS = ['Paramètres', 'Résultats', 'Courbes', 'DTS', 'Hypothèses'] as const;
function NodePanel({ node }: { node: ProcessNode }) {
  const model = unitModel(node.type), res = useApp((s) => s.result?.nodes[node.id]), result = useApp((s) => s.result), edges = useApp((s) => s.fs.edges);
  const { edit, removeNodes } = useApp.getState();
  const [tab, setTab] = useState<(typeof TABS)[number]>('Paramètres');
  const hist = useApp((s) => s.dyn?.hist[node.id]), rtd = useApp((s) => s.rtd?.find((r) => r.nodeId === node.id)), tInj = useApp((s) => s.dyn?.tInj ?? null), rtdShow = useApp((s) => s.rtdShow);
  const curves = [...(hist ? historyProfiles(hist) : []), ...(res?.profiles ?? [])];
  useEffect(() => { if (res && tab === 'Courbes' && !curves.length) setTab('Résultats'); if (tab === 'DTS' && !rtd) setTab('Résultats'); }, [res, tab, curves.length, rtd]);
  useEffect(() => { if (tInj !== null && useApp.getState().rtd?.some((r) => r.nodeId === node.id)) setTab('DTS'); }, [tInj, node.id]);
  useEffect(() => { if (rtdShow === node.id) setTab('DTS'); }, [rtdShow, node.id]);
  const list = model.ports.flatMap((p) => {
    const e = edges.find((x) => (p.dir === 'in' ? x.target === node.id && x.targetPort === p.id : x.source === node.id && x.sourcePort === p.id));
    const s = p.dir === 'out' ? res?.outlets[p.id] : e && result?.streams[e.id];
    return s ? [{ name: p.label, s }] : [];
  });
  return (
    <>
      <div className="insp-head">
        <Glyph type={node.type} size={44} />
        <div className="grow"><TextField className="title" label="Repère de l'équipement" value={node.name} onChange={(v) => edit((d) => { const n = d.nodes.find((x) => x.id === node.id); if (n) n.name = v; })} /><p className="muted">{model.label} · {model.description}</p></div>
        <button type="button" className="icon" aria-label="Supprimer l'équipement" title="Supprimer" onClick={() => removeNodes([node.id])}><Trash2 size={16} /></button>
      </div>
      <div className="tabs" role="tablist">{TABS.filter((t) => t !== 'DTS' || rtd).map((t) => <button key={t} type="button" role="tab" aria-selected={tab === t} disabled={t === 'Courbes' && !curves.length} onClick={() => setTab(t)}>{t}</button>)}</div>
      <div className="insp-body">
        {res?.alerts.filter((a) => tab === 'Résultats' || a.level !== 'info').map((a, i) => <p key={i} className={`note ${a.level}`}>{a.message}</p>)}
        {tab === 'Paramètres' && <ParamForm node={node} />}
        {tab === 'Résultats' && (res ? <>
          <dl className="metrics">{res.metrics.map((m) => <div key={m.key}><dt>{m.label}</dt><dd>{show(m.value, m.dim)}</dd></div>)}</dl>
          {list.length > 0 && <><h3>Courants</h3><StreamTable list={list} /></>}
          <p className="muted small">Écart de bilan : matière {fmt(res.errM)}, énergie {fmt(res.errH)}</p>
        </> : <p className="muted">Calcul en cours…</p>)}
        {tab === 'Courbes' && curves.map((p) => <Chart key={p.key} p={p} />)}
        {tab === 'DTS' && rtd && <RtdPanel r={rtd} />}
        {tab === 'Hypothèses' && <><p>Ce modèle est simplifié. Il repose sur :</p><ul className="assume">{model.assumptions.map((a) => <li key={a}>{a}</li>)}</ul></>}
      </div>
    </>
  );
}

function Overview() {
  const fs = useApp((s) => s.fs), result = useApp((s) => s.result), pid = useApp((s) => s.presetId), select = useApp((s) => s.select), edit = useApp((s) => s.edit);
  const p = PRESETS.find((x) => x.id === pid);
  const name = (id: string) => fs.nodes.find((n) => n.id === id)?.name ?? id;
  return (
    <>
      <div className="insp-head"><div className="grow"><TextField className="title" label="Nom du procédé" value={fs.name} onChange={(v) => edit((d) => { d.name = v; })} /><p className="muted">{fs.description || 'Procédé personnalisé'}</p></div></div>
      <div className="insp-body">
        {p && <><h3>À essayer</h3><ul className="assume">{p.tryThis.map((t) => <li key={t}>{t}</li>)}</ul></>}
        <RtdCompare />
        <h3>Courants</h3>
        {result && fs.edges.length ? (
          <table className="streams list"><thead><tr><th>De, vers</th><th>T</th><th>P</th><th>Débit</th></tr></thead><tbody>
            {fs.edges.map((e) => { const s = result.streams[e.id]; return s && <tr key={e.id}><th><button type="button" className="link" onClick={() => select({ kind: 'edge', id: e.id })}>{name(e.source)} → {name(e.target)}</button></th><td>{show(s.T, 'temperature')}</td><td>{show(s.P, 'pression')}</td><td>{show(s.m, 'debitMasse')}</td></tr>; })}
          </tbody></table>
        ) : <p className="muted">Glissez des équipements depuis la bibliothèque, puis reliez leurs ports.</p>}
      </div>
    </>
  );
}

function EdgePanel({ id }: { id: string }) {
  const fs = useApp((s) => s.fs), s = useApp((a) => a.result?.streams[id]), remove = useApp((a) => a.removeEdges), e = fs.edges.find((x) => x.id === id);
  if (!e) return null;
  const n = (i: string) => fs.nodes.find((x) => x.id === i)?.name;
  return (
    <>
      <div className="insp-head"><div className="grow"><h2 className="title">{n(e.source)} → {n(e.target)}</h2><p className="muted">Courant de procédé</p></div><button type="button" className="icon" aria-label="Supprimer la liaison" title="Supprimer" onClick={() => remove([id])}><Trash2 size={16} /></button></div>
      <div className="insp-body">{s && <StreamTable list={s.beta > 0 && s.beta < 1 ? [{ name: 'Total', s }] : [{ name: 'Courant', s }]} />}</div>
    </>
  );
}

export function Inspector() {
  const sel = useApp((s) => s.selected), node = useApp((s) => (sel?.kind === 'node' ? s.fs.nodes.find((n) => n.id === sel.id) : undefined));
  return <aside className="inspector" aria-label="Inspecteur">{node ? <NodePanel key={node.id} node={node} /> : sel?.kind === 'edge' ? <EdgePanel id={sel.id} /> : <Overview />}</aside>;
}
