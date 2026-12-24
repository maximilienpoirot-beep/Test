import { useMemo, useRef } from 'react';
import { Canvas } from '@react-three/fiber';
import { Grid } from '@react-three/drei';
import { Crosshair, Maximize, ScanLine } from 'lucide-react';
import { fullParams } from '../engine/flowsheet';
import { useApp } from '../store';
import { useScene } from '../store/scene';
import { show } from '../ui/units';
import { CameraRig } from './hologram/CameraRig';
import { HandCursor } from './hologram/HandCursor';
import { Hud } from './hologram/Hud';
import { PolarGrid } from './hologram/PolarGrid';
import { HOLO } from './hologram/theme';
import { buildPlant, type Plant as PlantLayout } from './layout';
import { LabelRig, Labels } from './Labels';
import { Pipes } from './Pipes';
import { Unit } from './Unit';

function FocusPanel() {
  const sel = useApp((s) => s.selected), node = useApp((s) => (sel?.kind === 'node' ? s.fs.nodes.find((n) => n.id === sel.id) : undefined)), r = useApp((s) => (sel?.kind === 'node' ? s.result?.nodes[sel.id] : undefined));
  const holo = useScene((s) => s.holo), hud = useScene((s) => s.hud), { focusOn, setHud } = useScene.getState();
  return (
    <div className="focus">
      {node && r && !(holo && hud) && <div className="focus-card"><b>{node.name}</b><dl>{r.metrics.slice(0, 3).map((m) => <div key={m.key}><dt>{m.label}</dt><dd>{show(m.value, m.dim)}</dd></div>)}</dl></div>}
      <div className="focus-tools">{node && <button type="button" onClick={() => focusOn(node.id)}><Crosshair size={15} />Centrer</button>}<button type="button" onClick={() => focusOn(null)}><Maximize size={15} />Vue d'ensemble</button>{holo && <button type="button" aria-pressed={hud} onClick={() => setHud(!hud)}><ScanLine size={15} />{hud ? 'Masquer le HUD' : 'Afficher le HUD'}</button>}</div>
    </div>
  );
}

function Workshop({ span }: { span: number }) {
  return (
    <>
      <color attach="background" args={['#e9eff4']} /><fog attach="fog" args={['#e9eff4', 70, 190]} />
      <hemisphereLight args={['#ffffff', '#c3cfda', 2.0]} />
      <directionalLight position={[span * 0.5, span * 0.9 + 6, span * 0.7]} intensity={1.7} castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0006} shadow-normalBias={0.03}><orthographicCamera attach="shadow-camera" args={[-span * 0.8, span * 0.8, span * 0.8, -span * 0.8, 0.5, span * 4]} /></directionalLight>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]} receiveShadow><planeGeometry args={[400, 400]} /><meshStandardMaterial color="#dfe7ee" roughness={1} /></mesh>
      <Grid position={[0, 0.004, 0]} args={[10, 10]} infiniteGrid cellSize={1} sectionSize={5} cellColor="#d0dae3" sectionColor="#bccad6" cellThickness={0.6} sectionThickness={0.9} fadeDistance={90} />
    </>
  );
}
function Hologram({ span, units }: { span: number; units: PlantLayout['units'] }) {
  return (
    <>
      <color attach="background" args={[HOLO.bg]} /><fog attach="fog" args={[HOLO.fog, 40, 150]} />
      <hemisphereLight args={['#dff6ff', '#27506e', 1.7]} /><directionalLight position={[span * 0.5, span * 0.9 + 6, span * 0.7]} intensity={1.1} />
      <PolarGrid radius={Math.max(30, span * 1.5)} /><Hud units={units} />
    </>
  );
}

export default function Plant() {
  const fs = useApp((s) => s.fs), holo = useScene((s) => s.holo), host = useRef<HTMLDivElement>(null);
  // L'implantation ne dépend que de la structure et des paramètres de gabarit
  const key = JSON.stringify([fs.nodes.map((n) => { const p = fullParams(n); return [n.id, n.type, n.name, n.position, p.N, p.feed, p.config]; }), fs.edges]);
  const plant = useMemo(() => buildPlant(useApp.getState().fs), [key]);
  const span = Math.max(plant.max[0] - plant.min[0], plant.max[2] - plant.min[2], 14);
  return (
    <>
      <Canvas flat shadows="percentage" dpr={[1, 2]} camera={{ fov: 32, near: 0.3, far: 260, position: [10, 12, 26] }} onPointerMissed={(e) => { if (e.type === 'click') useApp.getState().select(null); }}>
        {holo ? <Hologram span={span} units={plant.units} /> : <Workshop span={span} />}
        {plant.units.map((u) => <Unit key={u.id} u={u} />)}
        <Pipes routes={plant.routes} /><CameraRig plant={plant} /><LabelRig units={plant.units} host={host} />
      </Canvas>
      {!fs.nodes.length && <p className="empty">Ajoutez des équipements dans le schéma : l'usine se construit ici.</p>}
      <Labels units={plant.units} host={host} />
      <FocusPanel /><HandCursor />
    </>
  );
}
