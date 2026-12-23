import { useEffect, useMemo, useRef } from 'react';
import { Canvas } from '@react-three/fiber';
import { CameraControls, Grid } from '@react-three/drei';
import { Crosshair, Maximize } from 'lucide-react';
import * as THREE from 'three';
import { fullParams } from '../engine/flowsheet';
import { useApp } from '../store';
import { show } from '../ui/units';
import { buildPlant, type Plant as PlantLayout } from './layout';
import { LabelRig, Labels } from './Labels';
import { Pipes } from './Pipes';
import { Unit } from './Unit';

type Rig = { overview: () => void; focus: (id: string) => void };

function Camera({ plant, rig }: { plant: PlantLayout; rig: React.RefObject<Rig | null> }) {
  const ref = useRef<CameraControls>(null), loadId = useApp((s) => s.loadId), view = useApp((s) => s.view), box = useRef(plant);
  box.current = plant;
  const go = (min: THREE.Vector3, max: THREE.Vector3, smooth: boolean) => {
    const c = ref.current;
    if (!c) return;
    // Distance minimale pour que les huit coins de l'emprise tiennent dans l'image
    const cam = c.camera as THREE.PerspectiveCamera, ty = Math.tan((cam.fov * Math.PI) / 360) * 0.86, tx = ty * cam.aspect, m = min.clone().add(max).multiplyScalar(0.5);
    const back = new THREE.Vector3(0.3, 0.46, 1).normalize(), right = new THREE.Vector3(0, 1, 0).cross(back).normalize(), up = back.clone().cross(right);
    let d = 3;
    for (let i = 0; i < 8; i++) { const q = new THREE.Vector3(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z).sub(m), z = q.dot(back); d = Math.max(d, z + Math.abs(q.dot(right)) / tx, z + Math.abs(q.dot(up)) / ty); }
    const e = m.clone().addScaledVector(back, d);
    void c.setLookAt(e.x, e.y, e.z, m.x, m.y, m.z, smooth);
  };
  rig.current = {
    overview: () => go(new THREE.Vector3(...box.current.min), new THREE.Vector3(...box.current.max), true),
    focus: (id) => { const u = box.current.units.find((x) => x.id === id); if (u) { const m = 0.9; go(new THREE.Vector3(u.x - u.geo.w / 2 - m, 0, u.z - u.geo.d / 2 - m), new THREE.Vector3(u.x + u.geo.w / 2 + m, u.geo.h + m, u.z + u.geo.d / 2 + m), true); } },
  };
  useEffect(() => { const t = setTimeout(() => go(new THREE.Vector3(...box.current.min), new THREE.Vector3(...box.current.max), false), 60); return () => clearTimeout(t); }, [loadId, view]);
  return <CameraControls ref={ref} makeDefault minDistance={2} maxDistance={140} maxPolarAngle={Math.PI / 2 - 0.03} smoothTime={0.35} />;
}

function FocusPanel({ rig }: { rig: React.RefObject<Rig | null> }) {
  const sel = useApp((s) => s.selected), node = useApp((s) => (sel?.kind === 'node' ? s.fs.nodes.find((n) => n.id === sel.id) : undefined)), r = useApp((s) => (sel?.kind === 'node' ? s.result?.nodes[sel.id] : undefined));
  return (
    <div className="focus">
      {node && r && <div className="focus-card"><b>{node.name}</b><dl>{r.metrics.slice(0, 3).map((m) => <div key={m.key}><dt>{m.label}</dt><dd>{show(m.value, m.dim)}</dd></div>)}</dl></div>}
      <div className="focus-tools">{node && <button type="button" onClick={() => rig.current?.focus(node.id)}><Crosshair size={15} />Centrer</button>}<button type="button" onClick={() => rig.current?.overview()}><Maximize size={15} />Vue d'ensemble</button></div>
    </div>
  );
}

export default function Plant() {
  const fs = useApp((s) => s.fs), rig = useRef<Rig>(null), host = useRef<HTMLDivElement>(null);
  // L'implantation ne dépend que de la structure et des paramètres de gabarit
  const key = JSON.stringify([fs.nodes.map((n) => { const p = fullParams(n); return [n.id, n.type, n.name, n.position, p.N, p.feed, p.config]; }), fs.edges]);
  const plant = useMemo(() => buildPlant(useApp.getState().fs), [key]);
  const span = Math.max(plant.max[0] - plant.min[0], plant.max[2] - plant.min[2], 14);
  return (
    <>
      <Canvas flat shadows="percentage" dpr={[1, 2]} camera={{ fov: 32, near: 0.3, far: 260, position: [10, 12, 26] }} onPointerMissed={(e) => { if (e.type === 'click') useApp.getState().select(null); }}>
        <color attach="background" args={['#e9eff4']} /><fog attach="fog" args={['#e9eff4', 70, 190]} />
        <hemisphereLight args={['#ffffff', '#c3cfda', 2.0]} />
        <directionalLight position={[span * 0.5, span * 0.9 + 6, span * 0.7]} intensity={1.7} castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0006} shadow-normalBias={0.03}><orthographicCamera attach="shadow-camera" args={[-span * 0.8, span * 0.8, span * 0.8, -span * 0.8, 0.5, span * 4]} /></directionalLight>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]} receiveShadow><planeGeometry args={[400, 400]} /><meshStandardMaterial color="#dfe7ee" roughness={1} /></mesh>
        <Grid position={[0, 0.004, 0]} args={[10, 10]} infiniteGrid cellSize={1} sectionSize={5} cellColor="#d0dae3" sectionColor="#bccad6" cellThickness={0.6} sectionThickness={0.9} fadeDistance={90} />
        {plant.units.map((u) => <Unit key={u.id} u={u} />)}
        <Pipes routes={plant.routes} /><Camera plant={plant} rig={rig} /><LabelRig units={plant.units} host={host} />
      </Canvas>
      {!fs.nodes.length && <p className="empty">Ajoutez des équipements dans le schéma : l'usine se construit ici.</p>}
      <Labels units={plant.units} host={host} />
      <FocusPanel rig={rig} />
    </>
  );
}
