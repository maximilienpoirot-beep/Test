import { useRef } from 'react';
import { ChartSpline, Download, FlaskConical, FolderOpen, Hexagon, Undo2, Upload } from 'lucide-react';
import { PRESETS } from '../engine/presets';
import { useApp, type ViewMode } from '../store';
import { fileName, saveFile } from '../store/cloud';
import { useProjects } from '../store/projects';
import { useStudy } from '../store/study';
import { useScene } from '../store/scene';

const VIEWS: [ViewMode, string][] = [['scinde', 'Scindé'], ['pfd', 'Schéma'], ['usine', 'Usine 3D']];
export function Header() {
  const { fs, presetId, view, load, setView, setEditor, importJson, undo, setNotice } = useApp(), can = useApp((s) => s.past.length > 0), holo = useScene((s) => s.holo), file = useRef<HTMLInputElement>(null);
  const save = async () => { const err = await saveFile(fileName(fs.name), JSON.stringify(fs, null, 2)); if (err) setNotice({ text: err, error: true }); };
  return (
    <header className="top">
      <h1>Simulateur de procédés</h1>
      <select aria-label="Parcours guidé" value={presetId ?? ''} onChange={(e) => {
        if (e.target.value === '+') useProjects.getState().create();
        const p = PRESETS.find((x) => x.id === e.target.value); if (p) load(p.flowsheet, p.id);
      }}>
        {!presetId && <option value="">{fs.name}</option>}
        <optgroup label="Parcours guidé">{PRESETS.map((p) => <option key={p.id} value={p.id}>{p.level}. {p.title}</option>)}</optgroup><option value="+">Nouveau procédé…</option>
      </select>
      <button type="button" className="tool" onClick={() => useProjects.getState().setDialog(true)} title="Mes projets"><FolderOpen size={16} /><span>Mes projets</span></button>
      <div className="seg" role="group" aria-label="Affichage">{VIEWS.map(([v, l]) => <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>{l}</button>)}</div>
      <button type="button" className="tool" aria-pressed={holo} title={holo ? 'Revenir à l\'atelier clair (H)' : 'Mode hologramme (H)'} onClick={() => useScene.getState().setHolo()}><Hexagon size={16} /><span>{holo ? 'Atelier clair' : 'Hologramme'}</span></button>
      <button type="button" className="tool" title="Étudier : courbes, objectif, comparaison" onClick={() => void useStudy.getState().show()}><ChartSpline size={16} /><span>Étudier</span></button>
      <span className="grow" />
      <button type="button" className="tool" onClick={() => setEditor(true)}><FlaskConical size={16} /><span>Composés et réactions</span></button>
      <button type="button" className="tool" disabled={!can} onClick={undo} title="Annuler"><Undo2 size={16} /><span>Annuler</span></button>
      <button type="button" className="tool" onClick={() => file.current?.click()} title="Importer un procédé (JSON)"><Upload size={16} /><span>Importer</span></button>
      <button type="button" className="tool" onClick={() => void save()} title="Exporter le procédé (JSON)"><Download size={16} /><span>Exporter</span></button>
      <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void f.text().then(importJson); e.target.value = ''; }} />
    </header>
  );
}
