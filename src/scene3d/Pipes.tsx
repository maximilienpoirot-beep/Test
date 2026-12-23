/** Tuyauteries et particules : couleur = température du courant, vitesse = débit volumique calculé, blanc = gaz. */
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useApp } from '../store';
import { useScene } from '../store/scene';
import { Skin } from './hologram/skin';
import type { Route } from './layout';
import { GEO, reduced, STEEL, toColor } from './parts';

/** Le traceur teinte les particules en proportion de la concentration calculée */
const TRACER = new THREE.Color('#d6129b');
const BEND = 0.24, PITCH = 0.34;
function rounded(pts: Route['pts']): THREE.CurvePath<THREE.Vector3> {
  const path = new THREE.CurvePath<THREE.Vector3>(), v = pts.map((p) => new THREE.Vector3(...p));
  let cur = v[0];
  for (let i = 1; i < v.length - 1; i++) {
    const a = v[i - 1].distanceTo(v[i]), b = v[i].distanceTo(v[i + 1]), k = Math.min(BEND, a / 2, b / 2);
    const s = v[i].clone().lerp(v[i - 1], k / a), e = v[i].clone().lerp(v[i + 1], k / b);
    if (cur.distanceTo(s) > 1e-4) path.add(new THREE.LineCurve3(cur, s));
    path.add(new THREE.QuadraticBezierCurve3(s, v[i], e)); cur = e;
  }
  path.add(new THREE.LineCurve3(cur, v[v.length - 1]));
  return path;
}

function Pipe({ route }: { route: Route }) {
  const s = useApp((a) => a.result?.streams[route.id]), range = useApp((a) => a.range), sel = useApp((a) => a.selected?.kind === 'edge' && a.selected.id === route.id), select = useApp((a) => a.select);
  const mMax = useApp((a) => (a.result ? Math.max(1e-12, ...Object.values(a.result.streams).map((x) => x.m)) : 1));
  const on = !!s && s.m > 0, rad = on ? 0.055 + 0.06 * Math.sqrt(s.m / mMax) : 0.055;
  const curve = useMemo(() => rounded(route.pts), [route]);
  const geo = useMemo(() => new THREE.TubeGeometry(curve, Math.max(12, Math.round(route.length * 9)), 1, 14, false), [curve, route.length]);
  // Le tube est construit au rayon 1 puis ramené au rayon voulu : la section suit le débit sans recalcul de la courbe
  const shaped = useMemo(() => {
    const g = geo.clone(), pos = g.attributes.position, nor = g.attributes.normal;
    for (let i = 0; i < pos.count; i++) pos.setXYZ(i, pos.getX(i) - nor.getX(i) * (1 - rad), pos.getY(i) - nor.getY(i) * (1 - rad), pos.getZ(i) - nor.getZ(i) * (1 - rad));
    return g;
  }, [geo, rad]);
  useEffect(() => () => geo.dispose(), [geo]);
  useEffect(() => () => shaped.dispose(), [shaped]);
  const color = useMemo(() => (on ? toColor(s.T, range) : new THREE.Color('#b8c4cf')), [on, s, range]);
  return (
    <mesh geometry={shaped} onClick={(e) => { if (e.delta > 4) return; e.stopPropagation(); select({ kind: 'edge', id: route.id }); }} onPointerOver={() => { document.body.style.cursor = 'pointer'; }} onPointerOut={() => { document.body.style.cursor = ''; }}>
      <meshStandardMaterial color={color} transparent opacity={sel ? 0.75 : 0.42} emissive={sel ? '#1f6fd0' : '#000000'} emissiveIntensity={sel ? 0.5 : 0} roughness={0.25} depthWrite={false} />
    </mesh>
  );
}

/** Toutes les particules de tous les tuyaux dans un seul InstancedMesh. */
function Particles({ routes }: { routes: Route[] }) {
  const ref = useRef<THREE.InstancedMesh>(null), result = useApp((s) => s.result), range = useApp((s) => s.range), phase = useRef<Record<string, number>>({});
  const tracks = useMemo(() => routes.map((r) => { const c = rounded(r.pts), n = Math.max(8, Math.ceil(r.length * 14)); return { id: r.id, L: r.length, n: Math.max(2, Math.floor(r.length / PITCH)), pts: c.getSpacedPoints(n) }; }), [routes]);
  const total = tracks.reduce((a, t) => a + t.n, 0), m = useMemo(() => new THREE.Matrix4(), []), v = useMemo(() => new THREE.Vector3(), []);
  const Qmax = result ? Math.max(1e-15, ...Object.values(result.streams).map((s) => s.QL + s.QV)) : 1;
  const draw = (dt: number) => {
    const o = ref.current;
    if (!o) return;
    let k = 0;
    for (const t of tracks) {
      const s = result?.streams[t.id], Q = s ? s.QL + s.QV : 0;
      // Échelle comprimée : la vitesse croît avec le débit volumique, sans rendre immobiles les petits courants
      const ph = (phase.current[t.id] = ((phase.current[t.id] ?? 0) + (Q > 0 ? 0.25 + 2 * Math.pow(Q / Qmax, 0.35) : 0) * dt) % PITCH), step = t.L / t.n;
      for (let i = 0; i < t.n; i++, k++) {
        const u = ((i * step + ph * (step / PITCH)) / t.L) * (t.pts.length - 1), a = Math.min(t.pts.length - 2, Math.floor(u)), gas = !!s && ((i * 0.618) % 1) < s.beta, z = Q > 0 ? (gas ? 0.034 : 0.05) : 0;
        v.lerpVectors(t.pts[a], t.pts[a + 1], u - a); m.makeScale(z, z, z).setPosition(v); o.setMatrixAt(k, m);
      }
    }
    o.instanceMatrix.needsUpdate = true;
  };
  useLayoutEffect(() => {
    draw(0);
    const o = ref.current, c = new THREE.Color();
    if (!o) return;
    let k = 0;
    for (const t of tracks) { const s = result?.streams[t.id]; for (let i = 0; i < t.n; i++, k++) { const gas = !!s && ((i * 0.618) % 1) < s.beta; if (!s || gas) c.set('#ffffff'); else toColor(s.T, range, c).multiplyScalar(0.8); const tr = result?.tracer?.[t.id] ?? 0; if (tr > 0.005) c.lerp(TRACER, Math.min(1, Math.sqrt(tr) * 1.4)); o.setColorAt(k, c); } }
    if (o.instanceColor) o.instanceColor.needsUpdate = true;
  });
  useFrame((_, dt) => { if (!reduced) draw(Math.min(dt, 0.05)); });
  return total ? <instancedMesh key={total} ref={ref} args={[GEO.ball, undefined, total]} frustumCulled={false}><meshStandardMaterial roughness={0.35} /></instancedMesh> : null;
}

export function Pipes({ routes }: { routes: Route[] }) {
  const holo = useScene((s) => s.holo);
  return (
    <group>
      {routes.map((r) => <Pipe key={r.id} route={r} />)}<Particles routes={routes} />
      {/* Supports sous les longs tronçons horizontaux */}
      <Skin on={holo} level="nominal">{routes.flatMap((r) => r.pts.slice(1).flatMap((q, i) => { const p = r.pts[i], l = Math.hypot(q[0] - p[0], q[2] - p[2]); if (l < 3.4 || p[1] < 0.5 || Math.abs(p[1] - q[1]) > 0.01) return []; return [<mesh key={`${r.id}${i}`} geometry={GEO.box} material={STEEL} position={[(p[0] + q[0]) / 2, (p[1] - 0.12) / 2, (p[2] + q[2]) / 2]} scale={[0.07, p[1] - 0.12, 0.07]} />]; }))}</Skin>
    </group>
  );
}
