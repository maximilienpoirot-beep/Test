/** Pièces communes : coques en écorché, fluides thermiques, bulles, grains, agitateurs. Couleurs et niveaux viennent des résultats. */
import { useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { useFrame, type ThreeElements } from '@react-three/fiber';
import * as THREE from 'three';
import type { NodeResult, Params } from '../engine/schema';
import { useApp } from '../store';
import { thermalRgb, type ThermalRange } from '../ui/thermal';

export interface UnitProps { r: NodeResult | undefined; p: Params; id: string }
type Pos = [number, number, number];

export const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
export const STEEL = new THREE.MeshStandardMaterial({ color: '#aebbc7', metalness: 0.35, roughness: 0.45 });
export const DARK = new THREE.MeshStandardMaterial({ color: '#5b6b7a', metalness: 0.3, roughness: 0.55 });
export const SHELL = new THREE.MeshStandardMaterial({ color: '#c9d5df', metalness: 0.2, roughness: 0.4, side: THREE.DoubleSide });
export const GLASS = new THREE.MeshStandardMaterial({ color: '#a9cbe6', transparent: true, opacity: 0.2, roughness: 0.1, side: THREE.DoubleSide, depthWrite: false });
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1), BALL = new THREE.SphereGeometry(1, 10, 8), CYL = new THREE.CylinderGeometry(1, 1, 1, 28);

export const toColor = (T: number, r: ThermalRange, c = new THREE.Color()) => { const [a, b, d] = thermalRgb(T, r); return c.setRGB(a / 255, b / 255, d / 255, THREE.SRGBColorSpace); };
export const useRange = () => useApp((s) => s.range);
export const useTc = () => { const r = useRange(); return (T: number) => toColor(T, r); };
export const lerpAt = (v: number[], u: number) => { const k = Math.min(1, Math.max(0, u)) * (v.length - 1), i = Math.min(v.length - 2, Math.floor(k)); return v.length < 2 ? (v[0] ?? 298.15) : v[i] + (v[i + 1] - v[i]) * (k - i); };
/** Bruit reproductible : la répartition des particules ne porte aucune information */
export const rnd = (i: number, k: number) => { const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return s - Math.floor(s); };

export const Box = ({ s, m = STEEL, ...q }: { s: Pos; m?: THREE.Material } & ThreeElements['mesh']) => <mesh geometry={UNIT_BOX} material={m} scale={s} castShadow {...q} />;
export const Cyl = ({ r, h, m = STEEL, axis = 'y', ...q }: { r: number; h: number; m?: THREE.Material; axis?: 'x' | 'y' | 'z' } & ThreeElements['mesh']) =>
  <mesh geometry={CYL} material={m} scale={[r, h, r]} rotation={axis === 'x' ? [0, 0, Math.PI / 2] : axis === 'z' ? [Math.PI / 2, 0, 0] : [0, 0, 0]} castShadow {...q} />;

/** Fenêtre d'écorché tournée vers l'avant droit, face à la vue par défaut */
const CUT = 1.25, MID = 0.45, T0 = MID + CUT, TL = 2 * Math.PI - 2 * CUT;
/** Cuve verticale : coque ouverte sur l'avant, vitrage dans l'ouverture, fonds elliptiques */
export function Vessel({ r, y, h, head = 0.32, top = true }: { r: number; y: number; h: number; head?: number; top?: boolean }) {
  return (
    <group position={[0, y, 0]}>
      <mesh material={SHELL} position={[0, h / 2, 0]} castShadow><cylinderGeometry args={[r, r, h, 48, 1, true, T0, TL]} /></mesh>
      <mesh material={GLASS} position={[0, h / 2, 0]}><cylinderGeometry args={[r, r, h, 24, 1, true, MID - CUT, 2 * CUT]} /></mesh>
      <mesh material={SHELL} scale={[1, head, 1]} rotation={[Math.PI, 0, 0]}><sphereGeometry args={[r, 40, 10, 0, 2 * Math.PI, 0, Math.PI / 2]} /></mesh>
      {top && <mesh material={SHELL} position={[0, h, 0]} scale={[1, head, 1]} castShadow><sphereGeometry args={[r, 40, 10, 0, 2 * Math.PI, 0, Math.PI / 2]} /></mesh>}
      {[0, h].map((v) => <mesh key={v} material={STEEL} position={[0, v, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[r * 1.01, 0.028, 8, 48]} /></mesh>)}
    </group>
  );
}
/** Virole horizontale d'axe x, avec écorché vers l'avant et le haut */
export function Drum({ r, l, y, caps = true }: { r: number; l: number; y: number; caps?: boolean }) {
  return (
    <group position={[0, y, 0]} rotation={[0, 0, Math.PI / 2]}>
      <mesh material={SHELL} castShadow><cylinderGeometry args={[r, r, l, 48, 1, true, Math.PI * 0.42, Math.PI * 1.15]} /></mesh>
      <mesh material={GLASS}><cylinderGeometry args={[r, r, l, 32, 1, true, Math.PI * 1.57, Math.PI * 0.85]} /></mesh>
      {caps && [1, -1].map((s) => <mesh key={s} material={SHELL} position={[0, (s * l) / 2, 0]} rotation={[s > 0 ? 0 : Math.PI, 0, 0]} scale={[1, 0.35, 1]} castShadow><sphereGeometry args={[r, 32, 10, 0, 2 * Math.PI, 0, Math.PI / 2]} /></mesh>)}
      {[1, -1].map((s) => <mesh key={s} material={STEEL} position={[0, (s * l) / 2, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[r * 1.01, 0.03, 8, 40]} /></mesh>)}
    </group>
  );
}
export const Legs = ({ r, h, n = 4 }: { r: number; h: number; n?: number }) => <>{Array.from({ length: n }, (_, i) => { const a = (2 * Math.PI * (i + 0.5)) / n; return <Box key={i} m={DARK} s={[0.09, h, 0.09]} position={[r * Math.cos(a), h / 2, r * Math.sin(a)]} />; })}</>;
export const Saddles = ({ x, y, d }: { x: number; y: number; d: number }) => <>{[-x, x].map((v) => <Box key={v} m={DARK} s={[0.16, y, d]} position={[v, y / 2, 0]} />)}</>;
export const Nozzle = ({ p, d, l = 0.3, r = 0.1 }: { p: Pos; d: Pos; l?: number; r?: number }) =>
  <Cyl r={r} h={l} axis={d[0] ? 'x' : d[2] ? 'z' : 'y'} position={[p[0] - (d[0] * l) / 2, p[1] - (d[1] * l) / 2, p[2] - (d[2] * l) / 2]} />;

/** Cylindre dont la couleur suit un profil de température le long de son axe (indice 0 en haut, ou à gauche si axis = x). */
export function Thermal({ T, r, h, axis = 'y', opacity = 1, open = false, dim, ...q }: { T: number[]; r: number; h: number; axis?: 'x' | 'y'; opacity?: number; open?: boolean; dim?: number[] } & ThreeElements['mesh']) {
  const range = useRange(), geo = useMemo(() => new THREE.CylinderGeometry(1, 1, 1, 32, 40, open), [open]);
  useLayoutEffect(() => {
    const pos = geo.attributes.position, col = new Float32Array(pos.count * 3), c = new THREE.Color(), grey = new THREE.Color('#6b7280');
    for (let i = 0; i < pos.count; i++) {
      const u = 0.5 - pos.getY(i);
      toColor(lerpAt(T, u), range, c);
      if (dim) c.lerp(grey, 0.75 * (1 - lerpAt(dim, u)));
      c.toArray(col, i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }, [geo, T, range, dim]);
  useLayoutEffect(() => () => geo.dispose(), [geo]);
  return <mesh geometry={geo} scale={[r, h, r]} rotation={axis === 'x' ? [0, 0, Math.PI / 2] : [0, 0, 0]} {...q}><meshStandardMaterial vertexColors transparent={opacity < 1} opacity={opacity} roughness={0.35} side={open ? THREE.DoubleSide : THREE.FrontSide} depthWrite={opacity >= 1} /></mesh>;
}
/** Liquide d'une cuve verticale : hauteur = niveau calculé × hauteur utile */
export const Liquid = ({ T, r, y, h, level, opacity = 0.72 }: { T: number[]; r: number; y: number; h: number; level: number; opacity?: number }) =>
  level > 0.005 ? <Thermal T={T} r={r} h={h * level} opacity={opacity} position={[0, y + (h * level) / 2, 0]} /> : null;

/** Particules ascendantes (bulles, gouttes). Le nombre est proportionnel à la fraction calculée `amount`. */
export function Rising({ amount, r, y, h, speed = 0.7, size = 0.05, color = '#ffffff', max = 160, box, down = false }: { amount: number; r: number; y: number; h: number; speed?: number; size?: number; color?: string | THREE.Color; max?: number; box?: [number, number]; down?: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null), n = Math.min(max, Math.round(max * Math.min(1, Math.max(0, amount)))), m = useMemo(() => new THREE.Matrix4(), []);
  const draw = (t: number) => {
    const o = ref.current;
    if (!o) return;
    for (let i = 0; i < n; i++) {
      const a = 2 * Math.PI * rnd(i, 1), q = r * 0.9 * Math.sqrt(rnd(i, 2)), f = (rnd(i, 3) + (t * speed * (0.7 + 0.6 * rnd(i, 4))) / h) % 1, s = size * (0.6 + 0.8 * rnd(i, 5));
      m.makeScale(s, s, s).setPosition(box ? (rnd(i, 1) - 0.5) * box[0] : q * Math.cos(a) + 0.02 * Math.sin(5 * t + i), y + h * (down ? 1 - f : f), box ? (rnd(i, 2) - 0.5) * box[1] : q * Math.sin(a));
      o.setMatrixAt(i, m);
    }
    o.count = n; o.instanceMatrix.needsUpdate = true;
  };
  useLayoutEffect(() => draw(0));
  useFrame(({ clock }) => { if (!reduced && n) draw(clock.elapsedTime); });
  return <instancedMesh ref={ref} args={[BALL, undefined, max]} frustumCulled={false}><meshStandardMaterial color={color} transparent opacity={0.85} roughness={0.2} /></instancedMesh>;
}
/** Lit de grains : couleur selon la température locale, assombrie par la perte d'activité. `lift` agite le lit (fluidisation). */
export function Grains({ T, act, r, y, h, count = 700, size = 0.075, lift = 0 }: { T: number[]; act?: number[]; r: number; y: number; h: number; count?: number; size?: number; lift?: number }) {
  const ref = useRef<THREE.InstancedMesh>(null), range = useRange(), m = useMemo(() => new THREE.Matrix4(), []);
  const at = (i: number, t: number): Pos => {
    const a = 2 * Math.PI * rnd(i, 1), q = r * Math.sqrt(rnd(i, 2)), v = lift > 0 ? 0.5 + 0.5 * Math.sin(t * (1 + 2 * lift) * (0.5 + rnd(i, 6)) + 6.28 * rnd(i, 7)) : rnd(i, 3);
    return [q * Math.cos(a), y + h * (lift > 0 ? 0.35 * rnd(i, 3) + 0.65 * v * rnd(i, 8) ** 0.5 : v), q * Math.sin(a)];
  };
  const draw = (t: number) => { const o = ref.current; if (!o) return; for (let i = 0; i < count; i++) { const s = size * (0.8 + 0.4 * rnd(i, 5)); m.makeScale(s, s, s).setPosition(...at(i, t)); o.setMatrixAt(i, m); } o.instanceMatrix.needsUpdate = true; };
  useLayoutEffect(() => {
    draw(0);
    const o = ref.current, c = new THREE.Color(), grey = new THREE.Color('#3f4650');
    if (!o) return;
    for (let i = 0; i < count; i++) { const u = 1 - (at(i, 0)[1] - y) / h; toColor(lerpAt(T, u), range, c); if (act) c.lerp(grey, 0.8 * (1 - lerpAt(act, u))); o.setColorAt(i, c); }
    if (o.instanceColor) o.instanceColor.needsUpdate = true;
  });
  useFrame(({ clock }) => { if (lift > 0 && !reduced) draw(clock.elapsedTime); });
  return <instancedMesh ref={ref} args={[BALL, undefined, count]} frustumCulled={false}><meshStandardMaterial roughness={0.7} /></instancedMesh>;
}
/** Rotation proportionnelle à la vitesse calculée, ralentie 4 fois et plafonnée pour rester lisible à l'écran */
export function Spin({ rpm, children, axis = 'y', ...q }: { rpm: number; children: ReactNode; axis?: 'x' | 'y' | 'z' } & ThreeElements['group']) {
  const ref = useRef<THREE.Group>(null);
  useFrame((_, dt) => { if (ref.current && !reduced) ref.current.rotation[axis] += Math.min(9, (2 * Math.PI * rpm) / 4) * Math.min(dt, 0.05); });
  return <group ref={ref} {...q}>{children}</group>;
}
export function Agitator({ top, y, r, rpm }: { top: number; y: number; r: number; rpm: number }) {
  return (
    <group>
      <Box m={DARK} s={[0.34, 0.42, 0.34]} position={[0, top + 0.24, 0]} />
      <Spin rpm={rpm}>
        <Cyl r={0.035} h={top - y} position={[0, (top + y) / 2, 0]} />
        <Cyl r={r * 0.62} h={0.03} position={[0, y, 0]} />
        {[0, 1, 2, 3, 4, 5].map((i) => <Box key={i} s={[r * 0.34, 0.22, 0.025]} position={[r * 0.72 * Math.cos((i * Math.PI) / 3), y, r * 0.72 * Math.sin((i * Math.PI) / 3)]} rotation={[0, (-i * Math.PI) / 3, 0]} />)}
      </Spin>
    </group>
  );
}
export const Baffles = ({ r, y, h }: { r: number; y: number; h: number }) => <>{[0, 1, 2, 3].map((i) => { const a = (i * Math.PI) / 2 + Math.PI / 4; return <Box key={i} s={[r * 0.17, h, 0.025]} position={[r * 0.88 * Math.cos(a), y + h / 2, r * 0.88 * Math.sin(a)]} rotation={[0, -a, 0]} />; })}</>;
/** Objets répétés identiques en un seul appel de dessin */
export function Many({ items, geo, mat = STEEL }: { items: { p: Pos; s: Pos; ry?: number; rz?: number }[]; geo: THREE.BufferGeometry; mat?: THREE.Material }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const o = ref.current, d = new THREE.Object3D();
    if (!o) return;
    items.forEach((q, i) => { d.position.set(...q.p); d.scale.set(...q.s); d.rotation.set(0, q.ry ?? 0, q.rz ?? 0); d.updateMatrix(); o.setMatrixAt(i, d.matrix); });
    o.instanceMatrix.needsUpdate = true;
  });
  return <instancedMesh key={items.length} ref={ref} args={[geo, mat, items.length]} frustumCulled={false} castShadow />;
}
export const GEO = { box: UNIT_BOX, ball: BALL, cyl: CYL };
