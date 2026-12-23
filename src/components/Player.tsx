import { FlaskRound, Pause, Play, RotateCcw, X } from 'lucide-react';
import type { StartMode } from '../engine/solverDynamic';
import { useApp } from '../store';
import { SPEEDS } from '../store/history';
import { showDuration } from '../ui/units';

const LABEL: Record<number, string> = { 1: 'temps réel', 10: '10 s par seconde', 60: '1 min par seconde', 600: '10 min par seconde', 3600: '1 h par seconde', 21600: '6 h par seconde', 86400: '1 jour par seconde' };
/** Lecture de la simulation dynamique */
export function Player() {
  const dyn = useApp((s) => s.dyn), t = useApp((s) => s.result?.time), ready = useApp((s) => !!s.result), { play, pause, restart, stopDyn, setSpeed, injectTracer } = useApp.getState();
  return (
    <div className="player" role="group" aria-label="Simulation dynamique">
      <button type="button" className="play" disabled={!ready} onClick={() => (dyn?.playing ? pause() : void play())}>{dyn?.playing ? <Pause size={14} /> : <Play size={14} />}{dyn?.playing ? 'Pause' : dyn ? 'Reprendre' : 'Dynamique'}</button>
      {dyn && <>
        <output className="clock">{showDuration(t ?? 0)}</output>
        <button type="button" title="Revenir à t = 0" aria-label="Revenir à t = 0" onClick={() => void restart()}><RotateCcw size={14} /></button>
        <select aria-label="Vitesse de simulation" value={dyn.speed} onChange={(e) => setSpeed(Number(e.target.value))}>{SPEEDS.map((v) => <option key={v} value={v}>{LABEL[v]}</option>)}</select>
        <select aria-label="Point de départ" value={dyn.mode} onChange={(e) => void restart(e.target.value as StartMode)}><option value="permanent">Départ en régime permanent</option><option value="froid">Démarrage à froid</option></select>
      </>}
      <button type="button" disabled={!ready} onClick={() => void injectTracer()}><FlaskRound size={14} /><span className="lbl">Injecter traceur RTD</span></button>
      {dyn && <button type="button" title="Quitter la dynamique" aria-label="Quitter la dynamique" onClick={stopDyn}><X size={14} /></button>}
    </div>
  );
}
