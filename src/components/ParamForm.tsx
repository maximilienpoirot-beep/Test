import type { ParamValue, ProcessNode } from '../engine/schema';
import { defaults, recP, type ParamSpec } from '../engine/units/base';
import { unitModel } from '../engine/units';
import { useApp } from '../store';
import { fmt } from '../ui/units';
import { NumField } from './Fields';

function Composition({ value, onChange }: { value: Record<string, number>; onChange: (v: Record<string, number>) => void }) {
  const comps = useApp((s) => s.fs.compounds), openEditor = useApp((s) => s.setEditor);
  const rows = Object.entries(value), tot = rows.reduce((a, [, v]) => a + v, 0), free = comps.filter((c) => !(c.id in value));
  return (
    <div className="compo">
      {rows.map(([id, v]) => (
        <div key={id} className="compo-row">
          <span className="dot" style={{ background: comps.find((c) => c.id === id)?.color }} />
          <span className="grow">{comps.find((c) => c.id === id)?.name ?? id}</span>
          <NumField compact label={`Débit de ${id}`} value={v} dim="debitMol" min={0} onChange={(x) => onChange({ ...value, [id]: x })} />
          <span className="pct">{tot > 0 ? `${fmt((100 * v) / tot)} %` : ''}</span>
          <button type="button" className="x" aria-label={`Retirer ${id}`} onClick={() => { const { [id]: _, ...rest } = value; onChange(rest); }}>×</button>
        </div>
      ))}
      <div className="compo-row">
        <select aria-label="Ajouter un composé" value="" onChange={(e) => { if (e.target.value === '+') openEditor(true); else if (e.target.value) onChange({ ...value, [e.target.value]: 1 }); }}>
          <option value="">Ajouter un composé…</option>
          {free.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          <option value="+">Autre composé (éditeur)…</option>
        </select>
      </div>
    </div>
  );
}

function Reactions({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const rx = useApp((s) => s.fs.reactions), all = value.includes('*'), on = (id: string) => all || value.includes(id);
  if (!rx.length) return <button type="button" className="link" onClick={() => useApp.getState().setEditor(true)}>Aucune réaction définie. En créer une</button>;
  return <div className="rx-list">{rx.map((r) => (
    <label key={r.id}><input type="checkbox" checked={on(r.id)} onChange={() => {
      const next = rx.filter((q) => (q.id === r.id ? !on(q.id) : on(q.id))).map((q) => q.id);
      onChange(next.length === rx.length ? ['*'] : next);
    }} />{r.name}</label>
  ))}</div>;
}

function Field({ spec, value, onChange }: { spec: ParamSpec; value: ParamValue; onChange: (v: ParamValue) => void }) {
  const id = `p-${spec.key}`;
  switch (spec.kind) {
    case 'number': return <NumField id={id} label={spec.label} value={typeof value === 'number' ? value : spec.default} dim={spec.dim} min={spec.min} max={spec.max} onChange={onChange} />;
    case 'select': return <select id={id} value={String(value)} onChange={(e) => onChange(e.target.value)}>{spec.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>;
    case 'bool': return <input id={id} type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked)} />;
    case 'composition': return <Composition value={recP({ v: value }, 'v')} onChange={onChange} />;
    case 'reactions': return <Reactions value={Array.isArray(value) ? value : ['*']} onChange={onChange} />;
  }
}

export function ParamForm({ node }: { node: ProcessNode }) {
  const setParam = useApp((s) => s.setParam), model = unitModel(node.type), p = { ...defaults(model), ...node.params };
  const list = model.params.filter((s) => !s.when || s.when(p));
  if (!list.length) return <p className="muted">Aucun paramètre à régler.</p>;
  return (
    <div className="form">{list.map((s) => (
      <div key={`${node.id}-${s.key}`} className={s.kind === 'composition' || s.kind === 'reactions' ? 'row wide' : 'row'}>
        <label htmlFor={`p-${s.key}`} title={s.help}>{s.label}</label>
        <Field spec={s} value={p[s.key]} onChange={(v) => setParam(node.id, s.key, v)} />
      </div>
    ))}</div>
  );
}
