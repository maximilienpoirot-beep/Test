import type { Flowsheet } from '../../engine/schema';
import type { Output } from '../../study/outputs';
import { isWhole, valueOf, variables, type Target } from '../../study/params';
import type { Range } from '../../study/sweep';
import { useStudy } from '../../store/study';
import { show } from '../../ui/units';
import { NumField } from '../Fields';

/** Choix de l'équipement et du réglage, communs au balayage et à la recherche */
export function TargetPicker({ fs, t }: { fs: Flowsheet; t: Target }) {
  const nodeId = useStudy((s) => s.nodeId), choose = useStudy((s) => s.choose), node = fs.nodes.find((n) => n.id === nodeId);
  if (!node) return null;
  return <>
    <label className="field">Équipement<select value={node.id} onChange={(e) => choose(e.target.value)}>{fs.nodes.filter((n) => variables(fs, n).length > 0).map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}</select></label>
    <label className="field">Réglage<select value={t.key} onChange={(e) => choose(node.id, e.target.value)}>{variables(fs, node).map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</select></label>
    <p className="muted small">Valeur actuelle : {show(valueOf(node, t), t.dim)}</p>
  </>;
}
export function RangeFields({ t, r, wide }: { t: Target; r: Range; wide?: boolean }) {
  const setRange = useStudy((s) => s.setRange), whole = (v: number) => (isWhole(t) ? Math.round(v) : v), bad = !(r.max > r.min);
  return <>
    <div className="between"><label>De<NumField compact label="Début de la plage" value={r.min} dim={t.dim} min={t.min} max={t.max} onChange={(v) => setRange({ ...r, min: whole(v) }, wide)} /></label><label>à<NumField compact label="Fin de la plage" value={r.max} dim={t.dim} min={t.min} max={t.max} onChange={(v) => setRange({ ...r, max: whole(v) }, wide)} /></label></div>
    {bad && <p className="note attention">La fin doit être plus grande que le début.</p>}
  </>;
}
/** Grandeurs calculées, rangées par équipement */
export function OutputSelect({ list, value, onChange, label, empty }: { list: Output[]; value: string; onChange: (id: string) => void; label: string; empty?: string }) {
  const groups = [...new Set(list.map((o) => o.nodeId))];
  return <select aria-label={label} value={value} onChange={(e) => { if (e.target.value) onChange(e.target.value); }}>{empty && <option value="">{empty}</option>}{groups.map((g) => { const l = list.filter((o) => o.nodeId === g); return <optgroup key={g} label={l[0].unit}>{l.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</optgroup>; })}</select>;
}
