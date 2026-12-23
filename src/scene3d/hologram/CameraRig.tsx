/** Caméra : cadrages amortis (position et cible interpolées), interrompus dès que l'utilisateur agit. */
import { useEffect, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import { CameraControls } from '@react-three/drei';
import * as THREE from 'three';
import { useApp } from '../../store';
import { useScene } from '../../store/scene';
import type { Placed, Plant } from '../layout';
import { setCamera } from './cameraBus';

const USER = 0.35, TRAVEL = 0.75, M = 0.9;
const boxOf = (u: Placed) => [new THREE.Vector3(u.x - u.geo.w / 2 - M, 0, u.z - u.geo.d / 2 - M), new THREE.Vector3(u.x + u.geo.w / 2 + M, u.geo.h + M, u.z + u.geo.d / 2 + M)] as const;

export function CameraRig({ plant }: { plant: Plant }) {
  const ref = useRef<CameraControls>(null), loadId = useApp((s) => s.loadId), view = useApp((s) => s.view), focus = useScene((s) => s.focus), box = useRef(plant), dom = useThree((s) => s.gl.domElement), camera = useThree((s) => s.camera), done = useRef(0);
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
    c.smoothTime = TRAVEL;
    void c.setLookAt(e.x, e.y, e.z, m.x, m.y, m.z, smooth).then(() => { c.smoothTime = USER; });
  };
  const overview = (smooth = true) => go(new THREE.Vector3(...box.current.min), new THREE.Vector3(...box.current.max), smooth);
  const stop = () => { const c = ref.current; if (c) { c.stop(); c.smoothTime = USER; } };
  useEffect(() => { const t = setTimeout(() => { if (done.current === (useScene.getState().focus?.n ?? 0)) overview(false); }, 60); return () => clearTimeout(t); }, [loadId, view]);
  useEffect(() => {
    if (!focus || focus.n === done.current) return;
    done.current = focus.n;
    // Laisse la vue 3D prendre sa taille définitive si elle vient d'apparaître
    const t = setTimeout(() => { const u = box.current.units.find((x) => x.id === focus.id); if (u) go(...boxOf(u), true); else overview(); }, 30);
    return () => clearTimeout(t);
  }, [focus]);
  useEffect(() => {
    // Phase de capture : la transition s'arrête avant que le geste de l'utilisateur soit traité
    const ev = ['pointerdown', 'wheel', 'touchstart'] as const, o = { capture: true, passive: true };
    ev.forEach((k) => dom.addEventListener(k, stop, o));
    setCamera({
      stop, overview: () => overview(), rotate: (a, p) => { void ref.current?.rotate(a, p, true); }, dolly: (d) => { const c = ref.current; if (c) void c.dollyTo(c.distance * (1 - d), true); },
      pick: (x, y) => {
        const ray = new THREE.Raycaster(), hit = new THREE.Vector3(); ray.setFromCamera(new THREE.Vector2(x, y), camera);
        const b = new THREE.Box3(); let best: string | null = null, dist = Infinity;
        for (const u of box.current.units) { b.set(new THREE.Vector3(u.x - u.geo.w / 2, 0, u.z - u.geo.d / 2), new THREE.Vector3(u.x + u.geo.w / 2, u.geo.h, u.z + u.geo.d / 2)); if (ray.ray.intersectBox(b, hit)) { const d = hit.distanceTo(ray.ray.origin); if (d < dist) { dist = d; best = u.id; } } }
        return best;
      },
    });
    return () => { ev.forEach((k) => dom.removeEventListener(k, stop, o)); setCamera(null); };
  }, [dom, camera]);
  return <CameraControls ref={ref} makeDefault minDistance={2} maxDistance={140} maxPolarAngle={Math.PI / 2 - 0.03} smoothTime={USER} />;
}
