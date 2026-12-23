import { Box, Cyl, DARK, Legs, Liquid, Nozzle, Spin, STEEL, Thermal, useTc, Vessel, type UnitProps } from '../parts';

const T0 = [298.15];
export function Tank({ r, id, out }: UnitProps & { out?: boolean }) {
  const s = out ? undefined : r?.outlets.out, T = r?.visual.T ?? T0, level = s ? (s.m > 0 ? (s.beta < 0.5 ? 0.7 : 0) : 0) : (r?.visual.level ?? 0), gas = level === 0;
  return (
    <group>
      <Vessel r={0.62} y={0.3} h={1.35} head={0.25} /><Legs r={0.55} h={0.35} />
      {/* Un courant gazeux remplit toute la capacité, un liquide s'arrête à son niveau */}
      <Liquid T={T} r={0.58} y={0.3} h={1.35} level={gas ? 0.98 : level} opacity={gas ? 0.28 : 0.72} key={id} />
      <Nozzle p={[out ? -0.75 : 0.75, 0.6, 0]} d={[out ? -1 : 1, 0, 0]} l={0.24} />
    </group>
  );
}
export function Junction({ r }: UnitProps) {
  return (
    <group>
      <Cyl r={0.06} h={0.85} m={DARK} position={[0, 0.43, 0]} /><Cyl r={0.26} h={0.05} m={DARK} position={[0, 0.03, 0]} />
      <Thermal T={r?.visual.T ?? T0} r={0.27} h={0.5} position={[0, 1.1, 0]} />
      {[[0, 1.36], [0, 0.84]].map(([x, y]) => <Cyl key={y} r={0.3} h={0.05} position={[x, y, 0]} />)}
      <Cyl r={0.12} h={0.84} axis="x" position={[0, 1.1, 0]} /><Cyl r={0.12} h={0.84} axis="z" position={[0, 1.1, 0]} />
    </group>
  );
}
export function Pump({ r }: UnitProps) {
  const T = r?.visual.T ?? T0, tc = useTc();
  return (
    <group>
      <Box m={DARK} s={[1.6, 0.14, 0.7]} position={[0, 0.07, 0]} /><Box m={DARK} s={[0.18, 0.4, 0.5]} position={[0.35, 0.32, 0]} />
      <Cyl r={0.42} h={0.36} axis="x" position={[-0.4, 0.75, 0]} m={STEEL} />
      <mesh position={[-0.59, 0.75, 0]} rotation={[0, -Math.PI / 2, 0]}><torusGeometry args={[0.3, 0.07, 10, 32]} /><meshStandardMaterial color={tc(T[T.length - 1])} /></mesh>
      <Spin rpm={r?.visual.rpm ?? 0} axis="x" position={[-0.62, 0.75, 0]}>{[0, 1, 2, 3].map((i) => <Box key={i} s={[0.05, 0.44, 0.06]} rotation={[(i * Math.PI) / 4, 0, 0]} />)}</Spin>
      <Cyl r={0.3} h={0.75} axis="x" m={DARK} position={[0.35, 0.75, 0]} /><Nozzle p={[-0.85, 0.75, 0]} d={[-1, 0, 0]} l={0.24} /><Nozzle p={[-0.4, 1.4, 0]} d={[0, 1, 0]} l={0.35} />
    </group>
  );
}
export function Valve({ r }: UnitProps) {
  const T = r?.visual.T ?? T0, tc = useTc();
  return (
    <group>
      <Cyl r={0.05} h={0.8} m={DARK} position={[0, 0.4, 0]} />
      {[-1, 1].map((s) => <mesh key={s} position={[s * 0.18, 1, 0]} rotation={[0, 0, (s * Math.PI) / 2]} castShadow><coneGeometry args={[0.27, 0.38, 24]} /><meshStandardMaterial color={tc(s < 0 ? T[0] : T[T.length - 1])} /></mesh>)}
      <Cyl r={0.04} h={0.45} position={[0, 1.24, 0]} /><mesh position={[0, 1.48, 0]} rotation={[Math.PI / 2, 0, 0]} material={DARK}><torusGeometry args={[0.2, 0.03, 8, 24]} /></mesh>
      <Cyl r={0.12} h={0.12} axis="x" position={[-0.4, 1, 0]} /><Cyl r={0.12} h={0.12} axis="x" position={[0.4, 1, 0]} />
    </group>
  );
}
