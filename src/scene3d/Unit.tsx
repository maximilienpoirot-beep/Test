/** Équipement placé : géométrie par type, sélection et halo d'alerte. */
import { useRef, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { fullParams } from '../engine/flowsheet';
import type { UnitType } from '../engine/schema';
import { useApp } from '../store';
import { useScene } from '../store/scene';
import { useJarvis } from '../jarvis/store';
import { Skin } from './hologram/skin';
import { levelOf } from '../ui/status';
import { HOLO } from './hologram/theme';
import type { Placed } from './layout';
import { reduced, type UnitProps } from './parts';
import { AirCooler, DoublePipe, Plates, ReboilerCondenser, ShellTube } from './units/exchangers';
import { Cascade, FixedBed, FluidBed, Stirred, Tubular } from './units/reactors';
import { CipLine, Cyclone, Decanter, Evaporator, FilterPress, FlashDrum, PackedColumn, TrayColumn } from './units/separators';
import { Junction, Pump, Tank, Valve } from './units/utilities';

const DRAW: Record<UnitType, (q: UnitProps) => ReactNode> = {
  feed: (q) => <Tank {...q} />, product: (q) => <Tank {...q} out />, mixer: (q) => <Junction {...q} />, splitter: (q) => <Junction {...q} />, pump_compressor: (q) => <Pump {...q} />, valve: (q) => <Valve {...q} />,
  cstr: (q) => <Stirred {...q} kind="cstr" />, cstr_cascade: (q) => <Cascade {...q} />, pfr: (q) => <Tubular {...q} />, fixed_bed: (q) => <FixedBed {...q} />, semi_batch: (q) => <Stirred {...q} kind="semi" />, fluidized_bed: (q) => <FluidBed {...q} />, bioreactor: (q) => <Stirred {...q} kind="bio" />,
  hx_double_pipe: (q) => <DoublePipe {...q} />, hx_shell_tube: (q) => <ShellTube {...q} />, hx_plate: (q) => <Plates {...q} />, air_cooler: (q) => <AirCooler {...q} />, reboiler_condenser: (q) => <ReboilerCondenser {...q} />,
  flash_vl: (q) => <FlashDrum {...q} />, distillation_trays: (q) => <TrayColumn {...q} />, packed_column: (q) => <PackedColumn {...q} />, decanter_ll: (q) => <Decanter {...q} />, hydrocyclone: (q) => <Cyclone {...q} />, evaporator_multi_effect: (q) => <Evaporator {...q} />, filter: (q) => <FilterPress {...q} />, cip_line: (q) => <CipLine {...q} />,
};

function Halo({ u, level, holo }: { u: Placed; level: 'critique' | 'attention'; holo: boolean }) {
  // Halo additif natif : la bibliothèque de post-traitement n'accepte pas la version de three installée
  const ref = useRef<THREE.Group>(null), color = holo ? (level === 'critique' ? HOLO.red : HOLO.amber) : level === 'critique' ? '#e0302f' : '#f0a51e', blending = holo ? THREE.AdditiveBlending : THREE.NormalBlending, R = Math.hypot(u.geo.w, u.geo.d) / 2 + 0.15;
  useFrame(({ clock }) => {
    if (!ref.current || reduced) return;
    const s = 0.5 + 0.5 * Math.sin(clock.elapsedTime * (level === 'critique' ? 5 : 2.4));
    ref.current.children.forEach((c, i) => { const m = (c as THREE.Mesh).material as THREE.MeshBasicMaterial; m.opacity = i === 0 ? 0.35 + 0.55 * s : level === 'critique' ? 0.05 + 0.12 * s : 0.03 + 0.05 * s; });
  });
  return (
    <group ref={ref}>
      <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[R, R + 0.18, 64]} /><meshBasicMaterial color={color} transparent opacity={0.8} side={THREE.DoubleSide} blending={blending} /></mesh>
      <mesh position={[0, u.geo.h / 2, 0]} scale={[u.geo.w * 0.62, u.geo.h * 0.62, Math.max(u.geo.d, 1) * 0.72]} raycast={() => null}><sphereGeometry args={[1, 32, 20]} /><meshBasicMaterial color={color} transparent opacity={0.1} depthWrite={false} side={THREE.BackSide} blending={blending} /></mesh>
    </group>
  );
}

export function Unit({ u }: { u: Placed }) {
  const r = useApp((s) => s.result?.nodes[u.id]), node = useApp((s) => s.fs.nodes.find((n) => n.id === u.id)), sel = useApp((s) => s.selected?.kind === 'node' && s.selected.id === u.id), select = useApp((s) => s.select), holo = useScene((s) => s.holo), noted = useJarvis((s) => (s.notice?.signal.unitId === u.id ? s.notice.signal.level : null));
  if (!node) return null;
  const level = levelOf(r);
  return (
    <group position={[u.x, 0, u.z]} onClick={(e) => { if (e.delta > 4) return; e.stopPropagation(); select({ kind: 'node', id: u.id }); }} onPointerOver={(e) => { e.stopPropagation(); document.body.style.cursor = 'pointer'; useScene.getState().setHovered(u.id); }} onPointerOut={() => { document.body.style.cursor = ''; if (useScene.getState().hovered === u.id) useScene.getState().setHovered(null); }}>
      <Skin on={holo} level={level}>{DRAW[u.type]({ r, p: fullParams(node), id: u.id })}</Skin>
      {/* Volume invisible : cible de clic plus large que les pièces */}
      <mesh position={[0, u.geo.h / 2, 0]} scale={[u.geo.w, u.geo.h, u.geo.d]} visible={false}><boxGeometry /></mesh>
      {sel && !holo && <mesh position={[0, 0.025, 0]} rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[Math.hypot(u.geo.w, u.geo.d) / 2, Math.hypot(u.geo.w, u.geo.d) / 2 + 0.1, 64]} /><meshBasicMaterial color="#1f6fd0" /></mesh>}
      {(level !== 'nominal' || noted) && <Halo u={u} level={level !== 'nominal' ? level : (noted ?? 'attention')} holo={holo} />}
    </group>
  );
}
