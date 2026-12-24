import { lazy, Suspense, useEffect } from 'react';
import { ChemistryDialog } from './components/chem/ChemistryDialog';
import { ProjectsDialog } from './components/atelier/ProjectsDialog';
import { useProjects } from './store/projects';
import { StudyDialog } from './components/study/StudyDialog';
import { Header } from './components/Header';
import { Inspector } from './components/Inspector';
import { Library } from './components/Library';
import Pfd from './components/pfd/Pfd';
import { StatusBar } from './components/StatusBar';
import { useApp } from './store';
import { useScene } from './store/scene';
import { JarvisConsole } from './components/jarvis/Console';
import { useShortcuts } from './components/jarvis/useShortcuts';
import { THERMAL_GRADIENT } from './ui/thermal';
import { show } from './ui/units';

const Plant = lazy(() => import('./scene3d/Plant'));

function ThermalLegend() {
  const r = useApp((s) => s.range);
  return <div className="legend" aria-label="Échelle de température"><span>{show(r.min, 'temperature')}</span><i style={{ background: THERMAL_GRADIENT }} /><span>{show(r.max, 'temperature')}</span></div>;
}

export function App() {
  const view = useApp((s) => s.view), notice = useApp((s) => s.notice), setNotice = useApp((s) => s.setNotice), holo = useScene((s) => s.holo);
  useShortcuts();
  useEffect(() => { void useProjects.getState().sync(); }, []);
  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(null), notice.error ? 8000 : 3500); return () => clearTimeout(t); }, [notice, setNotice]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); useApp.getState().undo(); } };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);
  return (
    <div className="app">
      <Header />
      <main className={`work ${view}`}>
        {view !== 'usine' && <Library />}
        <div className="views">
          {view !== 'usine' && <section className="pane" aria-label="Schéma de procédé"><Pfd /></section>}
          {view !== 'pfd' && <section className={`pane plant ${holo ? 'holo' : ''}`} aria-label="Usine 3D"><Suspense fallback={<p className="loading">Chargement de la vue 3D…</p>}><Plant /></Suspense></section>}
          <ThermalLegend />
          <JarvisConsole />
        </div>
        <Inspector />
      </main>
      <StatusBar />
      <ChemistryDialog />
      <ProjectsDialog />
      <StudyDialog />
      {notice && <div className={`toast ${notice.error ? 'error' : ''}`} role="status">{notice.text}</div>}
    </div>
  );
}
