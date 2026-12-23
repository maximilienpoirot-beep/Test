/** Réticule et HUD de l'équipement actif (survolé, sinon sélectionné). */
import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { fullParams } from '../../engine/flowsheet';
import { unitModel } from '../../engine/units';
import { useApp } from '../../store';
import { useScene } from '../../store/scene';
import { show } from '../../ui/units';
import type { Placed } from '../layout';
import { reduced } from '../parts';
import { hudRows, levelOf } from '../../ui/status';
import { COLOR } from './theme';

const NONE = () => null;
function Reticle({ u, color }: { u: Placed; color: string }) {
  const a = useRef<THREE.Group>(null), b = useRef<THREE.Group>(null), R = Math.hypot(u.geo.w, u.geo.d) / 2 + 0.2;
  useFrame((_, dt) => { if (reduced) return; const d = Math.min(dt, 0.05); if (a.current) a.current.rotation.y += 0.55 * d; if (b.current) b.current.rotation.y -= 0.35 * d; });
  const arc = (r: number, w: number, from: number, len: number, o: number) => <mesh key={`${r}${from}`} rotation={[-Math.PI / 2, 0, 0]} raycast={NONE}><ringGeometry args={[r, r + w, 40, 1, from, len]} /><meshBasicMaterial color={color} transparent opacity={o} side={THREE.DoubleSide} depthWrite={false} blending={THREE.AdditiveBlending} /></mesh>;
  return (
    <group position={[u.x, 0.04, u.z]}>
      <group ref={a}>{[0, 1, 2].map((i) => arc(R, 0.09, (i * 2 * Math.PI) / 3, 1.5, 0.95))}</group>
      <group ref={b}>{[0, 1, 2, 3].map((i) => arc(R + 0.2, 0.035, (i * Math.PI) / 2, 1.1, 0.6))}</group>
    </group>
  );
}
export function Hud({ units }: { units: Placed[] }) {
  const sel = useApp((s) => (s.selected?.kind === 'node' ? s.selected.id : null)), hov = useScene((s) => s.hovered), hud = useScene((s) => s.hud), id = hov ?? sel;
  const u = units.find((x) => x.id === id), node = useApp((s) => s.fs.nodes.find((n) => n.id === id)), r = useApp((s) => (id ? s.result?.nodes[id] : undefined));
  if (!u || !node) return null;
  const level = levelOf(r);
  return (
    <>
      <Reticle u={u} color={COLOR[level]} />
      {hud && r && (
        <Html position={[u.x + u.geo.w / 2 + 0.25, u.geo.h * 0.8, u.z]} zIndexRange={[7, 7]} className={`hud ${level}`} style={{ pointerEvents: 'none' }}>
          <b>{node.name}</b><small>{unitModel(node.type).label}</small>
          <dl>{hudRows(r, fullParams(node)).map((q) => <div key={q.label} className={q.tone}><dt>{q.label}</dt><dd>{show(q.value, q.dim)}</dd></div>)}</dl>
        </Html>
      )}
    </>
  );
}
