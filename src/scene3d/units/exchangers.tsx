import { useMemo } from 'react';
import { Box, Cyl, DARK, Drum, GEO, GLASS, lerpAt, Many, Nozzle, Rising, Saddles, Spin, STEEL, Thermal, useTc, type UnitProps } from '../parts';

const T0 = [298.15], num = (v: unknown, d: number) => (typeof v === 'number' ? v : d);

export function DoublePipe({ r, p }: UnitProps) {
  const v = r?.visual, co = p.config === 'co';
  return (
    <group>
      <Saddles x={1.6} y={0.85} d={0.6} /><Thermal T={v?.T ?? T0} r={0.17} h={5.1} axis="x" position={[0, 1.2, 0]} />
      <Thermal T={v?.T2 ?? T0} r={0.38} h={4.6} axis="x" opacity={0.38} open position={[0, 1.2, 0]} />
      <mesh material={GLASS} position={[0, 1.2, 0]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.42, 0.42, 4.6, 40, 1, true]} /></mesh>
      {[-2.32, 2.32].map((x) => <Cyl key={x} r={0.46} h={0.08} axis="x" position={[x, 1.2, 0]} />)}{[-2, 2].map((x) => <Nozzle key={x} p={[x, 1.75, 0]} d={[0, 1, 0]} l={0.2} />)}
      {/* Flèche de circulation du fluide froid */}
      <mesh position={[0, 0.55, 0.5]} rotation={[0, 0, co ? -Math.PI / 2 : Math.PI / 2]} material={DARK}><coneGeometry args={[0.09, 0.3, 16]} /></mesh>
    </group>
  );
}
export function ShellTube({ r, p }: UnitProps) {
  const v = r?.visual, Ts = v?.T2 ?? T0, T = v?.T ?? T0, passes = Math.max(1, Math.round(num(p.passes, 2))), nb = Math.min(16, Math.max(1, Math.round(num(p.baffles, 8)))), tc = useTc();
  const tubes = useMemo(() => { const o: { y: number; z: number }[] = []; for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) { const y = i * 0.17, z = j * 0.17 + (i % 2 ? 0.085 : 0); if (Math.hypot(y, z) < 0.57) o.push({ y, z }); } return o; }, []);
  return (
    <group>
      <Saddles x={1.3} y={0.9} d={0.9} /><Drum r={0.72} l={4} y={1.5} />
      <Thermal T={Ts} r={0.68} h={3.9} axis="x" opacity={0.2} position={[0, 1.5, 0]} />
      {/* Chaque rangée porte la température de sa passe */}
      {tubes.map(({ y, z }, i) => { const pass = Math.min(passes - 1, Math.floor(((0.57 - y) / 1.14) * passes)), a = pass / passes, b = (pass + 1) / passes, l = [lerpAt(T, a), lerpAt(T, (a + b) / 2), lerpAt(T, b)]; return <Thermal key={i} T={pass % 2 ? l.reverse() : l} r={0.045} h={3.9} axis="x" position={[0, 1.5 + y, z]} />; })}
      {Array.from({ length: nb }, (_, i) => <group key={i} position={[-1.8 + (3.6 * (i + 0.5)) / nb, 1.5, 0]} rotation={[0, Math.PI / 2, 0]}><mesh material={STEEL}><circleGeometry args={[0.69, 32, i % 2 ? Math.PI * 1.12 : Math.PI * 0.12, Math.PI * 1.26]} /></mesh><mesh material={STEEL} rotation={[0, Math.PI, 0]}><circleGeometry args={[0.69, 32, i % 2 ? Math.PI * 0.62 - Math.PI : -Math.PI * 0.38, Math.PI * 1.26]} /></mesh></group>)}
      {[-2.02, 2.02].map((x) => <Cyl key={x} r={0.78} h={0.09} axis="x" position={[x, 1.5, 0]} />)}
      <mesh position={[-2.22, 1.5, 0]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.7, 0.7, 0.3, 32]} /><meshStandardMaterial color={tc(T[0])} transparent opacity={0.6} /></mesh>
      <Nozzle p={[-2.2, 2.4, 0]} d={[0, 1, 0]} l={0.35} /><Nozzle p={[-2.7, 1.15, 0]} d={[-1, 0, 0]} l={0.4} /><Nozzle p={[1.7, 1.5, 0.8]} d={[0, 0, 1]} l={0.2} /><Nozzle p={[-1.2, 2.4, 0]} d={[0, 1, 0]} l={0.25} />
    </group>
  );
}
export function Plates({ r, p }: UnitProps) {
  const v = r?.visual, n = Math.min(40, Math.max(3, Math.round(num(p.Np, 21)))), tc = useTc(), T = v?.T ?? T0, T2 = v?.T2 ?? T0, pitch = 1.7 / n, ang = (num(p.chevron, 60) * Math.PI) / 180;
  const ribs = useMemo(() => Array.from({ length: 9 }, (_, i) => [-1, 1].map((s) => ({ p: [0.93, 0.7 + i * 0.19, s * 0.25] as [number, number, number], s: [0.02, 0.03, 0.55] as [number, number, number], a: s * (Math.PI / 2 - ang) }))).flat(), [ang]);
  return (
    <group>
      <Box m={DARK} s={[2.2, 0.12, 1.3]} position={[0, 0.06, 0]} /><Box s={[0.1, 2.6, 1.4]} position={[-0.95, 1.4, 0]} /><Box s={[0.1, 2.6, 1.4]} position={[1.05, 1.4, 0]} />
      {[0.22, 2.58].map((y) => <Cyl key={y} r={0.05} h={2.2} axis="x" position={[0, y, 0]} />)}
      {/* Canaux alternés chaud / froid, colorés selon la hauteur */}
      {Array.from({ length: n }, (_, i) => { const hot = i % 2 === 0, l = hot ? T : T2, a = tc(lerpAt(l, 0)), b = tc(lerpAt(l, 1)); return <group key={i} position={[-0.85 + pitch * (i + 0.5), 1.4, 0]}>{[0, 1, 2, 3].map((k) => { const u = (k + 0.5) / 4, f = hot === (T[0] >= T[T.length - 1]) ? u : 1 - u; return <Box key={k} s={[pitch * 0.72, 0.55, 1.15]} position={[0, 0.82 - k * 0.55, 0]}><meshStandardMaterial color={a.clone().lerp(b, hot ? u : f)} roughness={0.4} /></Box>; })}</group>; })}
      {ribs.map((q, i) => <Box key={i} s={q.s} position={[1.11, q.p[1], q.p[2]]} rotation={[q.a, 0, 0]} m={DARK} />)}
      {[[2.2, -0.4], [0.7, -0.4], [0.7, 0.4], [2.2, 0.4]].map(([y, z]) => <Nozzle key={`${y}${z}`} p={[-1.2, y, z]} d={[-1, 0, 0]} l={0.25} />)}
    </group>
  );
}
export function AirCooler({ r }: UnitProps) {
  const v = r?.visual, T = v?.T ?? T0, air = v?.T2 ?? T0, tc = useTc();
  const fins = useMemo(() => Array.from({ length: 44 }, (_, i) => ({ p: [-1.95 + i * 0.0905, 2.6, 0] as [number, number, number], s: [0.012, 0.42, 2.2] as [number, number, number] })), []);
  return (
    <group>
      {[[-1.9, -1], [1.9, -1], [-1.9, 1], [1.9, 1]].map(([x, z]) => <Box key={`${x}${z}`} m={DARK} s={[0.12, 2.3, 0.12]} position={[x, 1.15, z]} />)}
      <Box s={[4, 0.12, 2.4]} position={[0, 2.32, 0]} m={GLASS} />
      {[-0.9, -0.45, 0, 0.45, 0.9].map((z) => <Thermal key={z} T={T} r={0.075} h={4} axis="x" position={[0, 2.6, z]} />)}<Many items={fins} geo={GEO.box} mat={GLASS} />
      {[-2.05, 2.05].map((x) => <Box key={x} s={[0.16, 0.5, 2.3]} position={[x, 2.6, 0]} />)}
      {[-1, 1].map((x) => <group key={x} position={[x, 1.6, 0]}><mesh material={STEEL} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.88, 0.05, 8, 40]} /></mesh><Box m={DARK} s={[0.3, 0.3, 0.3]} position={[0, -0.25, 0]} /><Spin rpm={v?.rpm ?? 0}>{[0, 1, 2].map((i) => <Box key={i} s={[1.6, 0.03, 0.2]} rotation={[0.3, (i * Math.PI) / 3, 0]} />)}</Spin></group>)}
      {(v?.rpm ?? 0) > 0 && <><Rising amount={0.5} r={1} y={0.4} h={2} box={[3.6, 1.8]} size={0.035} color={tc(air[0])} speed={1.2} max={90} /><Rising amount={0.5} r={1} y={2.9} h={0.9} box={[3.6, 1.8]} size={0.035} color={tc(air[air.length - 1])} speed={1.2} max={90} /></>}
    </group>
  );
}
export function ReboilerCondenser({ r }: UnitProps) {
  const v = r?.visual, T = v?.T ?? T0, T2 = v?.T2 ?? T0, on = (v?.gas ?? 0) > 0, tc = useTc(), Ti = v?.Ti;
  return (
    <group>
      <Saddles x={1.2} y={0.6} d={0.8} />{[[-1.2, -0.4], [1.2, -0.4]].map(([x, z]) => <Box key={x} m={DARK} s={[0.12, 3.1, 0.12]} position={[x, 1.55, z]} />)}
      <Drum r={0.6} l={3} y={1} /><Drum r={0.5} l={3} y={3.5} />
      {[-0.2, 0, 0.2].map((z) => <Thermal key={z} T={T} r={0.06} h={3.4} axis="x" position={[0, 0.85, z]} />)}{[-0.2, 0, 0.2].map((z) => <Thermal key={z} T={[...T2].reverse()} r={0.06} h={3.4} axis="x" position={[0, 3.55, z]} />)}
      {Ti !== undefined && <mesh position={[0, 0.9, 0]}><boxGeometry args={[2.9, 0.5, 0.95]} /><meshStandardMaterial color={tc(Ti)} transparent opacity={0.4} depthWrite={false} /></mesh>}
      <mesh material={GLASS} position={[-0.9, 2.25, 0]}><cylinderGeometry args={[0.18, 0.18, 1.6, 24, 1, true]} /></mesh><mesh material={GLASS} position={[0.9, 2.25, 0]}><cylinderGeometry args={[0.08, 0.08, 1.7, 20, 1, true]} /></mesh>
      {on && <group position={[-0.9, 0, 0]}><Rising amount={v?.gas ?? 0} r={0.15} y={1.2} h={2.1} size={0.04} max={70} speed={1.3} /></group>}{on && <group position={[0.9, 0, 0]}><Rising amount={v?.gas ?? 0} r={0.06} y={1.4} h={1.7} size={0.04} max={35} down color={Ti ? tc(Ti) : '#fff'} /></group>}
      {[[-2, 1], [-2, 3.5]].map(([x, y]) => <Nozzle key={y} p={[x, y, 0]} d={[-1, 0, 0]} l={0.45} />)}{[[2, 1], [2, 3.5]].map(([x, y]) => <Nozzle key={y} p={[x, y, 0]} d={[1, 0, 0]} l={0.45} />)}
    </group>
  );
}
