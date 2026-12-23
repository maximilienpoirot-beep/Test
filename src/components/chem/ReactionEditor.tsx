import { useState } from 'react';
import type { ReactionSpec } from '../../engine/schema';
import { checkStoichiometry } from '../../engine/formula';
import { RX_LIB } from '../../engine/reactions';
import { compound } from '../../engine/compounds';
import { compName, useApp } from '../../store';
import { fmt } from '../../ui/units';
import { NumField, TextField } from '../Fields';
import { KineticsForm } from './KineticsForm';

export function equation(r: ReactionSpec, label: (id: string) => string): string {
  const side = (s: 1 | -1) => Object.entries(r.stoich).filter(([, v]) => v * s > 0).map(([id, v]) => `${Math.abs(v) === 1 ? '' : `${fmt(Math.abs(v))} `}${label(id)}`).join(' + ') || '?';
  return `${side(-1)} ${r.kinetics.type === 'puissance' && r.kinetics.reversible ? '⇌' : '→'} ${side(1)}`;
}

export function ReactionEditor() {
  const fs = useApp((s) => s.fs), set = useApp((s) => s.setChemistry), [sel, setSel] = useState(fs.reactions[0]?.id ?? '');
  const r = fs.reactions.find((x) => x.id === sel), label = (id: string) => fs.compounds.find((c) => c.id === id)?.formula ?? compName(fs, id);
  const save = (n: ReactionSpec) => set(fs.compounds, fs.reactions.map((x) => (x.id === n.id ? n : x)));
  const create = () => {
    let i = 1;
    while (fs.reactions.some((x) => x.id === `reaction_${i}`)) i++;
    const n: ReactionSpec = { id: `reaction_${i}`, name: `Réaction ${i}`, stoich: {}, dHr: 0, phase: 'L', kinetics: { type: 'puissance', k0: 1e-3, Ea: 50000, orders: {} } };
    set(fs.compounds, [...fs.reactions, n]); setSel(n.id);
  };
  const fromLib = (id: string) => {
    const l = RX_LIB[id];
    if (!l) return;
    // Les composés manquants sont ajoutés avec la réaction
    const need = Object.keys(l.stoich).concat(l.kinetics.type === 'polymerisation' ? [l.kinetics.initiator] : []).filter((c) => !fs.compounds.some((x) => x.id === c));
    set([...fs.compounds, ...need.map(compound)], [...fs.reactions, structuredClone(l)]); setSel(l.id);
  };
  const chk = r && checkStoichiometry(r.stoich, fs.compounds), hasBoth = r && Object.values(r.stoich).some((v) => v < 0) && Object.values(r.stoich).some((v) => v > 0);
  const off = chk?.elements ? Object.entries(chk.elements) : [];
  return (
    <div className="split">
      <div className="side">
        <select aria-label="Ajouter une réaction type" value="" onChange={(e) => fromLib(e.target.value)}><option value="">Ajouter une réaction type…</option>{Object.values(RX_LIB).filter((l) => !fs.reactions.some((x) => x.id === l.id)).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
        <button type="button" className="btn" onClick={create}>Créer une réaction</button>
        <ul>{fs.reactions.map((x) => <li key={x.id}><button type="button" className={x.id === sel ? 'on' : ''} onClick={() => setSel(x.id)}>{x.name}<small>{equation(x, label)}</small></button></li>)}</ul>
      </div>
      {r && chk ? (
        <div className="detail">
          <p className="equation">{equation(r, label)}</p>
          {!hasBoth ? <p className="note info">Ajoutez au moins un réactif et un produit.</p>
            : chk.ok ? <p className="note ok">Équation équilibrée en masse{chk.elements && !off.length ? ' et en éléments' : ''}.</p>
              : <p className="note critique">Équation non équilibrée : écart de {fmt(100 * chk.massError)} % en masse{off.length ? ` (${off.map(([e, v]) => `${v > 0 ? '+' : ''}${fmt(v)} ${e}`).join(', ')})` : ''}. Le bilan matière du procédé sera faux.</p>}
          <div className="row"><label>Nom</label><TextField label="Nom de la réaction" value={r.name} onChange={(name) => save({ ...r, name })} /></div>
          <h3>Stœchiométrie <small>négatif = réactif</small></h3>
          {Object.entries(r.stoich).map(([id, v]) => (
            <div className="row" key={id}><label>{compName(fs, id)}</label><NumField compact label={`Coefficient de ${id}`} value={v} onChange={(x) => save({ ...r, stoich: { ...r.stoich, [id]: x } })} />
              <button type="button" className="x" aria-label={`Retirer ${id}`} onClick={() => { const { [id]: _, ...s } = r.stoich; save({ ...r, stoich: s }); }}>×</button></div>
          ))}
          <select aria-label="Ajouter une espèce" value="" onChange={(e) => { if (e.target.value) save({ ...r, stoich: { ...r.stoich, [e.target.value]: Object.values(r.stoich).some((v) => v < 0) ? 1 : -1 } }); }}><option value="">Ajouter une espèce…</option>{fs.compounds.filter((c) => !(c.id in r.stoich)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <h3>Thermique et cinétique</h3>
          <div className="row"><label>Enthalpie de réaction à 25 °C <small>(kJ/mol)</small></label><NumField label="Enthalpie de réaction" value={r.dHr / 1000} onChange={(v) => save({ ...r, dHr: v * 1000 })} /></div>
          <div className="row"><label htmlFor="ph">Phase</label><select id="ph" value={r.phase} onChange={(e) => save({ ...r, phase: e.target.value === 'G' ? 'G' : 'L' })}><option value="L">Liquide</option><option value="G">Gaz</option></select></div>
          <KineticsForm r={r} onChange={(kinetics) => save({ ...r, kinetics })} />
          <button type="button" className="btn danger" onClick={() => { set(fs.compounds, fs.reactions.filter((x) => x.id !== r.id)); setSel(fs.reactions.find((x) => x.id !== r.id)?.id ?? ''); }}>Supprimer la réaction</button>
        </div>
      ) : <p className="muted detail">Choisissez ou créez une réaction.</p>}
    </div>
  );
}
