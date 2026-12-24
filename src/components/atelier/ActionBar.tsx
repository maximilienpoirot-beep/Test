import { useEffect, useState } from 'react';
import { ArrowRight, Plus, Trash2, X } from 'lucide-react';
import { freePorts, nodeOf, ports } from '../../atelier/build';
import type { UnitType } from '../../engine/schema';
import { UNIT_MODELS } from '../../engine/units';
import type { PortSpec } from '../../engine/units/base';
import { useApp } from '../../store';
import { useAtelier } from '../../store/atelier';
import { Glyph } from '../Glyph';

const CATS = [...new Set(UNIT_MODELS.map((u) => u.category))];
function Picker({ through, onPick, onClose, children }: { /** Insertion : il faut aussi une sortie */ through: boolean; onPick: (t: UnitType) => void; onClose: () => void; children?: React.ReactNode }) {
  const list = UNIT_MODELS.filter((u) => u.ports.some((p) => p.dir === 'in') && (!through || u.ports.some((p) => p.dir === 'out')));
  return (
    <div className="picker" role="dialog" aria-label="Choisir un équipement">
      <header><b>{through ? 'Insérer sur cette liaison' : 'Ajouter après'}</b><button type="button" className="icon" aria-label="Fermer" onClick={onClose}><X size={18} /></button></header>
      {children}
      <div className="picker-list">{CATS.map((c) => { const l = list.filter((u) => u.category === c); return l.length > 0 && <section key={c}><h4>{c}</h4>{l.map((u) => <button key={u.type} type="button" onClick={() => onPick(u.type)}><Glyph type={u.type} size={28} />{u.label}</button>)}</section>; })}</div>
    </div>
  );
}
const Ports = ({ list, value, onChange, taken }: { list: PortSpec[]; value?: string; onChange: (id: string) => void; taken?: (id: string) => boolean }) => (
  <div className="chips" role="group">{list.map((p) => <button key={p.id} type="button" aria-pressed={value === p.id} onClick={() => onChange(p.id)}>{p.label}{taken?.(p.id) && <small> déjà alimentée</small>}</button>)}</div>
);

/** Actions au doigt sur l'équipement ou la liaison sélectionnée */
export function ActionBar() {
  const fs = useApp((s) => s.fs), sel = useApp((s) => s.selected), linking = useAtelier((s) => s.linking), [menu, setMenu] = useState(false), [port, setPort] = useState<string>();
  const { removeNodes, removeEdges, select } = useApp.getState(), { after, insert, setLinking, finish } = useAtelier.getState();
  useEffect(() => { setMenu(false); setPort(undefined); }, [sel?.id]);
  useEffect(() => { if (linking && !nodeOf(fs, linking.id)) setLinking(null); }, [fs, linking, setLinking]);

  if (linking) {
    const from = nodeOf(fs, linking.id), to = linking.target ? nodeOf(fs, linking.target) : undefined, outs = from ? freePorts(fs, from, 'out') : [];
    if (!from) return null;
    return (
      <div className="actions" role="status">
        <p>{to ? <>Quelle entrée de <b>{to.name}</b> ?</> : <>Touchez l'équipement que <b>{from.name}</b> doit alimenter.</>}</p>
        {to ? <Ports list={ports(to, 'in')} onChange={(p) => finish(to.id, p)} taken={(p) => fs.edges.some((e) => e.target === to.id && e.targetPort === p)} />
          : outs.length > 1 && <Ports list={outs} value={linking.port} onChange={(p) => setLinking({ ...linking, port: p })} />}
        <button type="button" onClick={() => setLinking(null)}>Annuler</button>
      </div>
    );
  }
  if (sel?.kind === 'edge') return (
    <div className="actions">
      {menu && <Picker through onClose={() => setMenu(false)} onPick={(t) => insert(sel.id, t)} />}
      <button type="button" onClick={() => setMenu(!menu)}><Plus size={16} />Insérer un équipement</button>
      <button type="button" className="danger" onClick={() => removeEdges([sel.id])}><Trash2 size={16} />Supprimer la liaison</button>
    </div>
  );
  const n = sel ? nodeOf(fs, sel.id) : undefined;
  if (!n) return null;
  const outs = freePorts(fs, n, 'out'), out = outs.find((p) => p.id === port) ?? outs[0];
  return (
    <div className="actions">
      {menu && out && <Picker through={false} onClose={() => setMenu(false)} onPick={(t) => after(n.id, t, out.id)}>{outs.length > 1 && <div className="picker-port">Sur la sortie <Ports list={outs} value={out.id} onChange={setPort} /></div>}</Picker>}
      {out ? <>
        <button type="button" onClick={() => setMenu(!menu)}><Plus size={16} />Ajouter après</button>
        <button type="button" onClick={() => { setMenu(false); setLinking({ id: n.id, port: out.id }); }}><ArrowRight size={16} />Relier à…</button>
      </> : ports(n, 'out').length > 0 && <p>Touchez une liaison pour y insérer un équipement.</p>}
      <button type="button" className="danger" onClick={() => { removeNodes([n.id]); select(null); }}><Trash2 size={16} />Supprimer</button>
    </div>
  );
}
