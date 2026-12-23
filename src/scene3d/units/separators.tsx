import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { EFFECT_PITCH, shownEffects, trayZone } from '../geometry';
import { Box, Cyl, DARK, Drum, GEO, GLASS, Legs, lerpAt, Liquid, Many, Nozzle, reduced, Rising, rnd, Saddles, SHELL, STEEL, Thermal, toColor, useRange, useTc, Vessel, type UnitProps } from '../parts';

const T0 = [298.15];

export function FlashDrum({ r, p }: UnitProps) {
  const v = r?.visual, T = v?.T ?? T0, level = v?.level ?? 0, over = (v?.flood ?? 0) > 1;
  return (
    <group>
      <Legs r={0.55} h={0.8} /><Vessel r={0.68} y={0.85} h={2.75} /><Liquid T={T} r={0.64} y={0.85} h={2.75} level={level} />
      {(v?.gas ?? 0) > 0 && level > 0 && <Rising amount={v?.gas ?? 0} r={0.55} y={0.9} h={2.75 * level} size={0.045} max={60} />}
      {/* Gouttes entraînées : densité liée au rapport à la vitesse limite */}
      {(v?.flood ?? 0) > 0.6 && <Rising amount={Math.min(1, ((v?.flood ?? 0) - 0.6) * 0.9)} r={0.55} y={0.85 + 2.75 * level} h={2.9 - 2.75 * level} size={0.028} color={over ? '#d9541e' : '#3b82f6'} speed={1.5} max={140} />}
      {p.demister !== false && <Cyl r={0.65} h={0.16} m={DARK} position={[0, 3.25, 0]} />}
      <Nozzle p={[-0.8, 2.3, 0]} d={[-1, 0, 0]} l={0.25} /><Nozzle p={[0, 4.05, 0]} d={[0, 1, 0]} l={0.35} /><Nozzle p={[0.8, 0.95, 0]} d={[1, 0, 0]} l={0.25} />
    </group>
  );
}
export function TrayColumn({ r, p }: UnitProps) {
  const v = r?.visual, { N, H, y0, yFeed } = trayZone(p), T = v?.T ?? T0, dz = H / N, flood = v?.flood ?? 0, tc = useTc(), froth = Math.min(0.92, 0.18 + 0.6 * flood);
  const trays = useMemo(() => Array.from({ length: N }, (_, i) => ({ p: [i % 2 ? 0.05 : -0.05, y0 + H - (i + 0.86) * dz, 0] as [number, number, number], s: [0.56, 0.025, 0.56] as [number, number, number] })), [N, H, y0, dz]);
  const downs = useMemo(() => Array.from({ length: N }, (_, i) => ({ p: [i % 2 ? -0.5 : 0.5, y0 + H - (i + 0.62) * dz, 0] as [number, number, number], s: [0.02, dz * 0.62, 0.5] as [number, number, number] })), [N, H, y0, dz]);
  const top = tc(T[0]), bot = tc(T[T.length - 1]);
  return (
    <group>
      <Cyl r={0.5} h={0.7} m={DARK} position={[0, 0.35, 0]} /><Vessel r={0.62} y={0.75} h={H + 0.7} /><Many items={trays} geo={GEO.cyl} /><Many items={downs} geo={GEO.box} />
      {Array.from({ length: N }, (_, i) => <mesh key={i} position={[0, y0 + H - (i + 0.86 - froth / 2) * dz, 0]}><cylinderGeometry args={[0.55, 0.55, dz * froth, 24]} /><meshStandardMaterial color={tc(lerpAt(T, N > 1 ? i / (N - 1) : 0))} transparent opacity={0.66} depthWrite={false} /></mesh>)}
      <Rising amount={flood > 0 ? 0.25 + 0.75 * Math.min(1, flood) : 0} r={0.5} y={y0} h={H} size={0.032} max={150} speed={1.4} />
      {/* Condenseur et ballon de reflux, rebouilleur */}
      <group position={[1.25, y0 + H + 0.35, 0]}><Cyl r={0.22} h={0.85} axis="x" /><mesh position={[0, 0.27, 0]}><boxGeometry args={[0.7, 0.12, 0.3]} /><meshStandardMaterial color={top} /></mesh></group>
      <Cyl r={0.06} h={0.6} axis="x" position={[0.6, y0 + H + 0.35, 0]} />
      <group position={[1.2, 0.7, 0]}><Cyl r={0.26} h={0.9} axis="x" /><mesh position={[0, 0.3, 0]}><boxGeometry args={[0.7, 0.12, 0.34]} /><meshStandardMaterial color={bot} /></mesh></group><Cyl r={0.06} h={0.5} axis="x" position={[0.62, 0.95, 0]} />
      <Nozzle p={[-0.95, yFeed, 0]} d={[-1, 0, 0]} l={0.4} /><Nozzle p={[1.8, y0 + H + 0.35, 0]} d={[1, 0, 0]} l={0.2} /><Nozzle p={[1.8, 0.7, 0]} d={[1, 0, 0]} l={0.2} />
    </group>
  );
}
export function PackedColumn({ r }: UnitProps) {
  const v = r?.visual, T = v?.T ?? T0, flood = v?.flood ?? 0, range = useRange(), ref = useRef<THREE.InstancedMesh>(null), n = 900, ring = useMemo(() => new THREE.CylinderGeometry(1, 1, 2, 8, 1, true), []);
  const beds = [[3.75, 1.6], [1.6, 1.6]];
  useLayoutEffect(() => {
    const o = ref.current, d = new THREE.Object3D(), c = new THREE.Color();
    if (!o) return;
    for (let i = 0; i < n; i++) { const [y, h] = beds[i % 2], a = 6.283 * rnd(i, 1), q = 0.54 * Math.sqrt(rnd(i, 2)), yy = y + h * rnd(i, 3); d.position.set(q * Math.cos(a), yy, q * Math.sin(a)); d.rotation.set(3 * rnd(i, 4), 3 * rnd(i, 5), 0); d.scale.setScalar(0.045); d.updateMatrix(); o.setMatrixAt(i, d.matrix); o.setColorAt(i, toColor(lerpAt(T, 1 - (yy - 1.6) / 3.75), range, c)); }
    o.instanceMatrix.needsUpdate = true; if (o.instanceColor) o.instanceColor.needsUpdate = true;
  });
  return (
    <group>
      <Cyl r={0.5} h={0.6} m={DARK} position={[0, 0.3, 0]} /><Vessel r={0.62} y={0.65} h={5.5} />
      <instancedMesh ref={ref} args={[ring, undefined, n]} frustumCulled={false}><meshStandardMaterial side={THREE.DoubleSide} roughness={0.5} /></instancedMesh>
      {[1.55, 3.7].map((y) => <Cyl key={y} r={0.58} h={0.04} position={[0, y, 0]} />)}<Cyl r={0.45} h={0.08} m={STEEL} position={[0, 5.55, 0]} /><Cyl r={0.5} h={0.06} m={STEEL} position={[0, 3.45, 0]} />
      <Liquid T={[T[T.length - 1]]} r={0.58} y={0.65} h={0.8} level={0.6} />{flood > 0.8 && <Liquid T={[T[0]]} r={0.58} y={1.6} h={3.75} level={Math.min(1, flood - 0.5)} opacity={0.35} />}
      {flood > 0 && <><Rising amount={0.2 + 0.6 * Math.min(1, flood)} r={0.5} y={1.2} h={4.6} size={0.03} speed={1.4} max={110} /><Rising amount={0.2 + 0.6 * Math.min(1, flood)} r={0.5} y={0.9} h={4.6} size={0.028} speed={1.7} max={110} down color="#2f7fdc" /></>}
      <Nozzle p={[-0.8, 1.05, 0]} d={[-1, 0, 0]} l={0.25} /><Nozzle p={[-0.8, 5.7, 0]} d={[-1, 0, 0]} l={0.4} /><Nozzle p={[0, 6.65, 0]} d={[0, 1, 0]} l={0.4} /><Nozzle p={[0.8, 0.8, 0]} d={[1, 0, 0]} l={0.25} />
    </group>
  );
}
export function Decanter({ r }: UnitProps) {
  const v = r?.visual, T = v?.T ?? T0, level = v?.level ?? 0.5, sep = v?.sep ?? 0, tc = useTc(), y0 = 0.72, H = 1.3;
  // level : position de l'interface ; les couches restent dans la virole
  const band = (a: number, b: number) => { const s = new THREE.Shape(), f = (u: number) => Math.sqrt(Math.max(0, 0.42 - (u * H - H / 2) ** 2)); const n = 14; for (let i = 0; i <= n; i++) { const u = a + ((b - a) * i) / n; if (i) s.lineTo(f(u), y0 + u * H); else s.moveTo(f(u), y0 + u * H); } for (let i = n; i >= 0; i--) { const u = a + ((b - a) * i) / n; s.lineTo(-f(u), y0 + u * H); } return s; };
  const geos = useMemo(() => [band(0, level), band(level, 0.97)].map((s) => { const g = new THREE.ExtrudeGeometry(s, { depth: 3.5, bevelEnabled: false }); g.translate(0, 0, -1.75); g.rotateY(Math.PI / 2); return g; }), [level]);
  return (
    <group>
      <Saddles x={1.2} y={0.85} d={1} /><Drum r={0.7} l={3.7} y={1.4} />
      <mesh geometry={geos[0]}><meshStandardMaterial color={tc(T[0])} transparent opacity={0.8} depthWrite={false} /></mesh><mesh geometry={geos[1]}><meshStandardMaterial color="#e2a93b" transparent opacity={0.6} depthWrite={false} /></mesh>
      {/* Gouttes légères qui montent dans la phase lourde, coalescées à l'interface */}
      <group position={[-0.4, 0, 0]}><Rising amount={v ? 0.25 + 0.75 * (1 - sep) : 0} r={0.4} y={y0 + 0.08} h={Math.max(0.1, H * level - 0.08)} box={[2.4, 0.8]} size={0.045} color="#f0c25b" speed={0.18} max={130} /></group>
      <Box s={[0.05, 0.95, 1.1]} position={[1.45, 1.2, 0]} m={GLASS} />
      <Nozzle p={[-2.2, 1.4, 0]} d={[-1, 0, 0]} l={0.35} /><Nozzle p={[2.2, 1.85, 0]} d={[1, 0, 0]} l={0.6} /><Nozzle p={[1.4, 1.4, 0.8]} d={[0, 0, 1]} l={0.2} />
    </group>
  );
}
export function Cyclone({ r }: UnitProps) {
  const v = r?.visual, T = v?.T ?? T0, tc = useTc(), ref = useRef<THREE.InstancedMesh>(null), n = 220, sep = v?.sep ?? 0, on = !!v && sep > 0, w = Math.min(3, 0.6 + (v?.rpm ?? 1) * 0.05), m = useMemo(() => new THREE.Matrix4(), []);
  // Double vortex : la part séparée descend le long de la paroi, le reste remonte au centre
  const nOut = Math.round(n * (0.35 + 0.5 * sep));
  const draw = (t: number) => {
    const o = ref.current;
    if (!o) return;
    for (let i = 0; i < n; i++) {
      const out = i < nOut, f = (rnd(i, 1) + t * 0.22 * w * (0.8 + 0.4 * rnd(i, 2))) % 1, y = out ? 3.3 - 2.5 * f : 1 + 2.7 * f, wall = y > 2.7 ? 0.66 : 0.12 + (0.54 * (y - 0.75)) / 1.95, q = out ? wall * 0.92 : Math.min(0.16, wall * 0.5), a = 6.283 * rnd(i, 3) + (out ? 14 * f : 22 * f) + t * w, s = on ? (out ? 0.035 : 0.022) : 0;
      m.makeScale(s, s, s).setPosition(q * Math.cos(a), y, -q * Math.sin(a)); o.setMatrixAt(i, m);
    }
    o.instanceMatrix.needsUpdate = true;
  };
  useLayoutEffect(() => { draw(0); const o = ref.current; if (!o) return; const a = new THREE.Color('#8a5a14'), b = new THREE.Color('#2f7fdc'); for (let i = 0; i < n; i++) o.setColorAt(i, i < nOut ? a : b); if (o.instanceColor) o.instanceColor.needsUpdate = true; });
  useFrame(({ clock }) => { if (on && !reduced) draw(clock.elapsedTime); });
  return (
    <group>
      <Legs r={0.75} h={2.7} n={3} /><mesh material={GLASS} position={[0, 3.1, 0]}><cylinderGeometry args={[0.7, 0.7, 0.8, 40, 1, true]} /></mesh><mesh position={[0, 1.725, 0]}><cylinderGeometry args={[0.7, 0.14, 1.95, 40, 1, true]} /><meshStandardMaterial color={tc(T[0])} transparent opacity={0.28} side={THREE.DoubleSide} depthWrite={false} /></mesh>
      <mesh material={STEEL} position={[0, 2.7, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.72, 0.035, 8, 40]} /></mesh><Cyl r={0.74} h={0.06} position={[0, 3.52, 0]} />
      <instancedMesh ref={ref} args={[GEO.ball, undefined, n]} frustumCulled={false}><meshStandardMaterial /></instancedMesh>
      <Cyl r={0.17} h={1.3} position={[0, 3.5, 0]} m={GLASS} /><Nozzle p={[0, 4.15, 0]} d={[0, 1, 0]} l={0.6} r={0.13} /><Nozzle p={[-0.85, 3.1, 0.45]} d={[-1, 0, 0]} l={0.6} /><Cyl r={0.14} h={0.4} position={[0, 0.58, 0]} /><Nozzle p={[0.85, 0.5, 0]} d={[1, 0, 0]} l={0.85} />
    </group>
  );
}
export function Evaporator({ r, p }: UnitProps) {
  const k = shownEffects(p), v = r?.visual, T = v?.T ?? T0, w = k * EFFECT_PITCH;
  return (
    <group>
      {Array.from({ length: k }, (_, i) => { const Ti = lerpAt(T, k > 1 ? i / (k - 1) : 0), Ts = v?.T2 ? lerpAt(v.T2, k > 1 ? i / (k - 1) : 0) : Ti; return (
        <group key={i} position={[-w / 2 + EFFECT_PITCH * (i + 0.5), 0, 0]}>
          <Legs r={0.5} h={0.55} /><Vessel r={0.6} y={0.6} h={3} /><Liquid T={[Ti]} r={0.56} y={0.6} h={3} level={v?.level ?? 0} />
          {[0, 1, 2, 3, 4, 5].map((j) => <Thermal key={j} T={[Ts]} r={0.055} h={1.05} position={[0.33 * Math.cos((j * Math.PI) / 3), 1.4, 0.33 * Math.sin((j * Math.PI) / 3)]} />)}
          <Rising amount={v?.gas ?? 0} r={0.5} y={0.9} h={2.5} size={0.045} max={90} />
          {i < k - 1 && <Cyl r={0.08} h={0.9} axis="x" position={[EFFECT_PITCH / 2, 3.3, 0]} />}
        </group>); })}
      <Nozzle p={[-w / 2 - 0.1, 2.9, 0.3]} d={[-1, 0, 0]} l={0.6} /><Nozzle p={[-w / 2 - 0.1, 1.5, -0.2]} d={[-1, 0, 0]} l={0.6} /><Nozzle p={[w / 2 + 0.1, 0.8, 0.2]} d={[1, 0, 0]} l={0.6} /><Nozzle p={[w / 2 + 0.1, 1.5, -0.4]} d={[1, 0, 0]} l={0.7} /><Nozzle p={[w / 2 - EFFECT_PITCH / 2, 4.25, 0]} d={[0, 1, 0]} l={0.6} />
    </group>
  );
}
export function FilterPress({ r }: UnitProps) {
  const v = r?.visual, T = v?.T ?? T0, tc = useTc(), n = 9, cake = Math.min(1, Math.max(0, v?.cake ?? 0)), pitch = 2.6 / n;
  return (
    <group>
      <Saddles x={1.55} y={0.5} d={1.2} />{[-0.68, 0.68].map((z) => <Cyl key={z} r={0.05} h={3.3} axis="x" position={[0, 1.3, z]} />)}<Box s={[0.18, 1.7, 1.4]} position={[-1.55, 1.3, 0]} /><Box s={[0.18, 1.7, 1.4]} position={[1.55, 1.3, 0]} />
      {Array.from({ length: n }, (_, i) => <group key={i} position={[-1.3 + pitch * (i + 0.5), 1.3, 0]}><Box s={[0.05, 1.45, 1.15]} m={SHELL} />{/* Épaisseur proportionnelle au gâteau calculé */}{cake > 0 && <Box s={[Math.max(0.004, (pitch - 0.06) * cake), 1.3, 1.02]} position={[0.025 + ((pitch - 0.06) * cake) / 2, 0, 0]}><meshStandardMaterial color="#a57a35" roughness={0.9} /></Box>}<Box s={[Math.max(0.004, (pitch - 0.06) * (1 - cake)), 1.3, 1.02]} position={[pitch - 0.035 - ((pitch - 0.06) * (1 - cake)) / 2, 0, 0]}><meshStandardMaterial color={tc(T[0])} transparent opacity={0.55} depthWrite={false} /></Box></group>)}
      <Box s={[2.8, 0.1, 1.2]} m={DARK} position={[0, 0.3, 0.1]} /><Nozzle p={[-1.9, 1.3, 0]} d={[-1, 0, 0]} l={0.3} /><Nozzle p={[1.9, 0.9, 0]} d={[1, 0, 0]} l={0.3} /><Nozzle p={[0, 0.35, 0.85]} d={[0, 0, 1]} l={0.3} />
    </group>
  );
}
const CIP = ['#5aa9e6', '#8b6fe0', '#e06a9a'];
export function CipLine({ r }: UnitProps) {
  const v = r?.visual, T = v?.T ?? T0, step = v?.step ?? -1, src = [0, 1, 0, 2, 0][step] ?? -1, tc = useTc(), dirt = v?.profile?.[0] ?? 0;
  return (
    <group>
      {[-1.6, 0, 1.6].map((x, i) => <group key={x} position={[x, 0, -0.35]}><Legs r={0.42} h={0.75} /><Vessel r={0.52} y={0.8} h={1.6} head={0.25} /><mesh position={[0, 1.44, 0]}><cylinderGeometry args={[0.48, 0.48, 1.25, 28]} /><meshStandardMaterial color={CIP[i]} transparent opacity={src === i ? 0.9 : 0.4} /></mesh><Cyl r={0.06} h={0.5} position={[0, 0.55, 0.3]} />{src === i && <mesh position={[0, 0.62, 0.62]}><sphereGeometry args={[0.1, 16, 12]} /><meshStandardMaterial color="#0aac23" emissive="#0aac23" emissiveIntensity={0.6} /></mesh>}</group>)}
      <Thermal T={T} r={0.14} h={4.8} axis="x" position={[0, 0.5, 0.6]} />
      {/* Encrassement restant dans la ligne nettoyée */}
      {dirt > 0.01 && <mesh position={[0, 0.5, 0.6]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.15 + 0.08 * dirt, 0.15 + 0.08 * dirt, 4.4, 24, 1, true]} /><meshStandardMaterial color="#7a5a34" transparent opacity={0.25 + 0.6 * dirt} side={THREE.DoubleSide} /></mesh>}
      <mesh position={[2.35, 0.5, 0.6]} rotation={[0, Math.PI / 2, 0]}><torusGeometry args={[0.17, 0.03, 8, 24]} /><meshStandardMaterial color={tc(T[T.length - 1])} /></mesh>
    </group>
  );
}
