import { useState } from 'react';
import type { ComponentSpec, Dim } from '../../engine/schema';
import { customCompound, LIBRARY } from '../../engine/compounds';
import { molarMass } from '../../engine/formula';
import { useApp } from '../../store';
import { fmt } from '../../ui/units';
import { NumField, TextField } from '../Fields';

const KIND: Record<ComponentSpec['kind'], string> = { condensable: 'Condensable (Antoine)', gaz: 'Gaz permanent (Henry)', lourd: 'Liquide non volatil', solide: 'Solide' };

export function CompoundEditor() {
  const fs = useApp((s) => s.fs), set = useApp((s) => s.setChemistry), [sel, setSel] = useState(fs.compounds[0]?.id ?? '');
  const c = fs.compounds.find((x) => x.id === sel), avail = LIBRARY.filter((l) => !fs.compounds.some((x) => x.id === l.id));
  const usedBy = (id: string) => fs.reactions.filter((r) => id in r.stoich).map((r) => r.name);
  const patch = (p: Partial<ComponentSpec>) => c && set(fs.compounds.map((x) => (x.id === c.id ? { ...x, ...p } : x)), fs.reactions);
  const create = () => {
    let i = 1;
    while (fs.compounds.some((x) => x.id === `espece_${i}`)) i++;
    const n = customCompound(`espece_${i}`, `Espèce ${i}`);
    set([...fs.compounds, n], fs.reactions); setSel(n.id);
  };
  const num = (label: string, value: number, on: (v: number) => void, dim: Dim = 'none', suffix = '', min?: number) => (
    <div className="row"><label>{label}{suffix && <small> ({suffix})</small>}</label><NumField label={label} value={value} dim={dim} min={min} onChange={on} /></div>
  );
  return (
    <div className="split">
      <div className="side">
        <select aria-label="Ajouter depuis la bibliothèque" value="" onChange={(e) => { const l = LIBRARY.find((x) => x.id === e.target.value); if (l) { set([...fs.compounds, structuredClone(l)], fs.reactions); setSel(l.id); } }}>
          <option value="">Ajouter de la bibliothèque…</option>{avail.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
        <button type="button" className="btn" onClick={create}>Créer une espèce</button>
        <ul>{fs.compounds.map((x) => <li key={x.id}><button type="button" className={x.id === sel ? 'on' : ''} onClick={() => setSel(x.id)}><span className="dot" style={{ background: x.color }} />{x.name}<small>{x.formula}</small></button></li>)}</ul>
      </div>
      {c ? (
        <div className="detail">
          <div className="row"><label>Nom</label><TextField label="Nom" value={c.name} onChange={(name) => patch({ name })} /></div>
          <div className="row"><label>Formule brute</label><TextField label="Formule" value={c.formula ?? ''} onChange={(formula) => { const M = molarMass(formula); patch(M ? { formula, M } : { formula }); }} /></div>
          {c.formula && !molarMass(c.formula) && <p className="note attention">Formule illisible : la masse molaire doit être saisie à la main.</p>}
          {num('Masse molaire', c.M * 1000, (v) => patch({ M: v / 1000 }), 'none', 'g/mol', 1e-3)}
          <div className="row"><label htmlFor="ck">Comportement</label><select id="ck" value={c.kind} onChange={(e) => {
            const kind = e.target.value as ComponentSpec['kind'];
            patch({ kind, ...(kind === 'condensable' && !c.antoine ? { antoine: { A: 9.1, B: 1300, C: -55, Tmin: 250, Tmax: 450 } } : {}), ...(kind === 'gaz' && !c.henry ? { henry: { H298: 4e9, dHsol: -12000 } } : {}) });
          }}>{Object.entries(KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
          {num('Masse volumique liquide', c.rhoLiq, (rhoLiq) => patch({ rhoLiq }), 'masseVol', '', 1)}
          {num('Viscosité à 25 °C', c.muLiq, (muLiq) => patch({ muLiq }), 'viscosite', '', 1e-9)}
          {num('Cp liquide', c.cpLiq[0], (v) => patch({ cpLiq: [v, 0, 0, 0] }), 'none', 'J/mol/K', 1)}
          {num('Cp gaz, coefficient a', c.cpGas[0], (v) => patch({ cpGas: [v, c.cpGas[1], c.cpGas[2], c.cpGas[3]] }), 'none', 'J/mol/K')}
          {num('Cp gaz, coefficient b', c.cpGas[1], (v) => patch({ cpGas: [c.cpGas[0], v, c.cpGas[2], c.cpGas[3]] }), 'none', 'J/mol/K²')}
          {c.kind === 'condensable' && c.antoine && <>
            {num('Température d\'ébullition', c.Tb, (Tb) => patch({ Tb }), 'temperature')}
            {num('Enthalpie de vaporisation', c.dHvap / 1000, (v) => patch({ dHvap: v * 1000 }), 'none', 'kJ/mol', 0)}
            {(['A', 'B', 'C'] as const).map((k) => <div key={k}>{num(`Antoine ${k}`, c.antoine![k], (v) => patch({ antoine: { ...c.antoine!, [k]: v } }), 'none', k === 'A' ? 'log₁₀ Pa' : 'K')}</div>)}
            <p className="muted small">log₁₀(P) = A − B/(T + C), P en Pa et T en K. Valide de {fmt(c.antoine.Tmin - 273.15)} à {fmt(c.antoine.Tmax - 273.15)} °C, extrapolé au-delà.</p>
          </>}
          {c.kind === 'gaz' && c.henry && num('Constante de Henry à 25 °C', c.henry.H298, (H298) => patch({ henry: { ...c.henry!, H298 } }), 'pression', '', 1)}
          <div className="row"><label htmlFor="cl">Phase en décantation</label><select id="cl" value={c.llPhase} onChange={(e) => patch({ llPhase: e.target.value === 'aqueuse' ? 'aqueuse' : 'organique' })}><option value="aqueuse">Aqueuse</option><option value="organique">Organique</option></select></div>
          <div className="row"><label htmlFor="cc">Couleur</label><input id="cc" type="color" value={c.color} onChange={(e) => patch({ color: e.target.value })} /></div>
          {usedBy(c.id).length ? <p className="muted small">Utilisé par : {usedBy(c.id).join(', ')}. Retirez-le de ces réactions pour pouvoir le supprimer.</p>
            : <button type="button" className="btn danger" onClick={() => { set(fs.compounds.filter((x) => x.id !== c.id), fs.reactions); setSel(fs.compounds.find((x) => x.id !== c.id)?.id ?? ''); }}>Retirer du procédé</button>}
        </div>
      ) : <p className="muted detail">Choisissez ou créez un composé.</p>}
    </div>
  );
}
