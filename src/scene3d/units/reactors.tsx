import { shownTanks, TANK_PITCH } from '../geometry';
import { Agitator, Baffles, Cyl, DARK, GLASS, Grains, Legs, lerpAt, Liquid, Nozzle, Rising, Saddles, SHELL, STEEL, Thermal, useTc, Vessel, type UnitProps } from '../parts';

const T0 = [298.15], num = (v: unknown, d: number) => (typeof v === 'number' ? v : d);

/** Cuve agitée ; sert au RPA, au semi-continu et au bioréacteur */
export function Stirred({ r, p, kind }: UnitProps & { kind: 'cstr' | 'semi' | 'bio' }) {
  const v = r?.visual, T = v?.T ?? T0, level = v?.level ?? 0, tc = useTc(), jacket = kind === 'bio' || p.mode === 'refroidi', Tj = v?.T2 ?? (jacket ? [num(p.Tc, 298.15)] : null);
  const gas = v?.gas ?? 0, full = level <= 0;
  return (
    <group>
      <Legs r={0.8} h={0.6} /><Vessel r={0.95} y={0.65} h={2.15} />
      <Liquid T={[T[T.length - 1]]} r={0.9} y={0.65} h={2.15} level={full ? 0.99 : level} opacity={full ? 0.25 : 0.55} />
      <Baffles r={0.92} y={0.8} h={1.8} /><Agitator top={3.1} y={1.15} r={0.62} rpm={v?.rpm ?? 0} />
      {Tj && [0.95, 1.2, 1.45, 1.7, 1.95].map((y, i, a) => <mesh key={y} position={[0, y, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[1.02, 0.055, 8, 56]} /><meshStandardMaterial color={tc(lerpAt(Tj, 1 - i / (a.length - 1)))} /></mesh>)}
      {gas > 0 && level > 0 && <Rising amount={Math.min(1, gas * 4)} r={0.85} y={0.75} h={2.15 * level - 0.15} size={0.045} />}
      {kind === 'bio' && <mesh position={[0, 0.75, 0]} rotation={[Math.PI / 2, 0, 0]} material={STEEL}><torusGeometry args={[0.5, 0.05, 8, 40]} /></mesh>}
      {kind === 'bio' && <Nozzle p={[0, 0.75, 1.1]} d={[0, 0, 1]} l={0.6} r={0.06} />}{kind === 'bio' && <Nozzle p={[0.55, 3.2, 0]} d={[0, 1, 0]} l={0.35} />}
      {kind === 'semi' && <Nozzle p={[-0.55, 3.2, 0.3]} d={[0, 1, 0]} l={0.35} r={0.08} />}
      <Nozzle p={[-1.12, 2.5, 0]} d={[-1, 0, 0]} /><Nozzle p={[1.12, 1, 0]} d={[1, 0, 0]} />
    </group>
  );
}
export function Cascade({ r, p }: UnitProps) {
  const k = shownTanks(p), v = r?.visual, T = v?.T ?? T0, w = k * TANK_PITCH;
  return (
    <group>
      {Array.from({ length: k }, (_, i) => (
        <group key={i} position={[-w / 2 + TANK_PITCH * (i + 0.5), 0, 0]}>
          <Legs r={0.42} h={0.7} /><Vessel r={0.55} y={0.7} h={1.75} /><Liquid T={[lerpAt(T, k > 1 ? i / (k - 1) : 0)]} r={0.51} y={0.7} h={1.75} level={v?.level ?? 0} />
          <Agitator top={2.65} y={1.05} r={0.36} rpm={v?.rpm ?? 0} />{i > 0 && <Cyl r={0.06} h={0.36} axis="x" position={[-TANK_PITCH / 2, 1.9 - 0.02 * i, 0]} />}
        </group>
      ))}
      <Nozzle p={[-w / 2 - 0.05, 2.3, 0]} d={[-1, 0, 0]} l={0.25} /><Nozzle p={[w / 2 + 0.05, 1, 0]} d={[1, 0, 0]} l={0.25} />
    </group>
  );
}
export function Tubular({ r }: UnitProps) {
  const v = r?.visual;
  return (
    <group>
      <Saddles x={1.8} y={0.85} d={0.6} /><Thermal T={v?.T ?? T0} r={0.27} h={5.2} axis="x" position={[0, 1.2, 0]} />
      <mesh material={GLASS} position={[0, 1.2, 0]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.38, 0.38, 5.1, 40, 1, true]} /></mesh>
      {[-2.6, 2.6].map((x) => <Cyl key={x} r={0.42} h={0.07} axis="x" position={[x, 1.2, 0]} />)}{[-1.3, 0, 1.3].map((x) => <mesh key={x} material={STEEL} position={[x, 1.2, 0]} rotation={[0, Math.PI / 2, 0]}><torusGeometry args={[0.385, 0.025, 8, 36]} /></mesh>)}
      <Nozzle p={[-2.8, 1.2, 0]} d={[-1, 0, 0]} l={0.25} /><Nozzle p={[2.8, 1.2, 0]} d={[1, 0, 0]} l={0.25} />
    </group>
  );
}
export function FixedBed({ r }: UnitProps) {
  const v = r?.visual;
  return (
    <group>
      <Legs r={0.62} h={0.75} /><Vessel r={0.75} y={0.8} h={3.4} /><Cyl r={0.7} h={0.04} m={DARK} position={[0, 1.05, 0]} />
      <Grains T={v?.T ?? T0} act={v?.profile} r={0.66} y={1.12} h={2.75} count={1300} size={0.062} />
      <Nozzle p={[0, 4.85, 0]} d={[0, 1, 0]} l={0.45} /><Nozzle p={[0.9, 0.75, 0]} d={[1, 0, 0]} l={0.45} />
    </group>
  );
}
export function FluidBed({ r }: UnitProps) {
  const v = r?.visual, T = v?.T ?? T0, on = (v?.gas ?? 0) > 0, level = v?.level ?? 0.4;
  return (
    <group>
      <Legs r={0.62} h={0.45} /><Vessel r={0.8} y={0.5} h={3.5} /><Cyl r={0.76} h={0.05} m={SHELL} position={[0, 0.98, 0]} />
      <Grains T={[T[T.length - 1]]} r={0.68} y={1.05} h={2.9 * level} count={700} size={0.045} lift={on ? 0.4 + (v?.gas ?? 0) : 0} />
      {on && <Rising amount={Math.min(1, (v?.gas ?? 0) * 1.6)} r={0.6} y={1.05} h={2.9 * level} size={0.12} speed={1.1} max={40} />}
      <Nozzle p={[-0.95, 0.7, 0]} d={[-1, 0, 0]} l={0.3} /><Nozzle p={[0, 4.65, 0]} d={[0, 1, 0]} l={0.45} />
    </group>
  );
}
