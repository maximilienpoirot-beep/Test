import { useRef } from 'react';
import { Download, FlaskConical, Hexagon, Undo2, Upload } from 'lucide-react';
import { PRESETS } from '../engine/presets';
import { useApp, type ViewMode } from '../store';
import { useScene } from '../store/scene';

const VIEWS: [ViewMode, string][] = [['scinde', 'Scindé'], ['pfd', 'Schéma'], ['usine', 'Usine 3D']];
export function Header() {
  const { fs, presetId, view, load, setView, setEditor, importJson, undo } = useApp(), can = useApp((s) => s.past.length > 0), holo = useScene((s) => s.holo), file = useRef<HTMLInputElement>(null);
  const save = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(fs, null, 2)], { type: 'application/json' })), a = document.createElement('a');
    a.href = url; a.download = `${fs.name.normalize('NFD').replace(/[^\w]+/g, '-').toLowerCase() || 'procede'}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <header className="top">
      <h1>Simulateur de procédés</h1>
      <select aria-label="Parcours guidé" value={presetId ?? ''} onChange={(e) => {
        if (e.target.value === '+') load({ version: 1, name: 'Nouveau procédé', description: '', thermo: 'ideal', compounds: structuredClone(PRESETS[0].flowsheet.compounds), reactions: [], nodes: [], edges: [] });
        const p = PRESETS.find((x) => x.id === e.target.value); if (p) load(p.flowsheet, p.id);
      }}>
        {!presetId && <option value="">Procédé personnalisé</option>}
        <optgroup label="Parcours guidé">{PRESETS.map((p) => <option key={p.id} value={p.id}>{p.level}. {p.title}</option>)}</optgroup><option value="+">Nouveau procédé vide</option>
      </select>
      <div className="seg" role="group" aria-label="Affichage">{VIEWS.map(([v, l]) => <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>{l}</button>)}</div>
      <button type="button" className="tool" aria-pressed={holo} title={holo ? 'Revenir à l\'atelier clair (H)' : 'Mode hologramme (H)'} onClick={() => useScene.getState().setHolo()}><Hexagon size={16} /><span>{holo ? 'Atelier clair' : 'Hologramme'}</span></button>
      <span className="grow" />
      <button type="button" className="tool" onClick={() => setEditor(true)}><FlaskConical size={16} /><span>Composés et réactions</span></button>
      <button type="button" className="tool" disabled={!can} onClick={undo} title="Annuler"><Undo2 size={16} /><span>Annuler</span></button>
      <button type="button" className="tool" onClick={() => file.current?.click()} title="Importer un procédé (JSON)"><Upload size={16} /><span>Importer</span></button>
      <button type="button" className="tool" onClick={save} title="Exporter le procédé (JSON)"><Download size={16} /><span>Exporter</span></button>
      <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void f.text().then(importJson); e.target.value = ''; }} />
    </header>
  );
}
