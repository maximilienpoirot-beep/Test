/** Étiquettes DOM projetées à chaque image : nettes, cliquables, décalées si elles se chevauchent. */
import { useRef, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useApp } from '../store';
import { show } from '../ui/units';
import type { Placed } from './layout';

const v = new THREE.Vector3();
/** Dans le Canvas : place les étiquettes */
export function LabelRig({ units, host }: { units: Placed[]; host: RefObject<HTMLDivElement | null> }) {
  const boxes = useRef<{ x: number; y: number; w: number; h: number }[]>([]);
  useFrame(({ camera, size }) => {
    const root = host.current;
    if (!root) return;
    boxes.current.length = 0;
    const list = units.map((u) => { v.set(u.x, u.geo.h + 0.25, u.z).project(camera); return { id: u.id, x: (v.x * 0.5 + 0.5) * size.width, y: (-v.y * 0.5 + 0.5) * size.height, z: v.z }; }).sort((a, b) => a.z - b.z);
    for (const p of list) {
      const el = root.querySelector<HTMLElement>(`[data-id="${CSS.escape(p.id)}"]`);
      if (!el) continue;
      const w = el.offsetWidth, h = el.offsetHeight;
      let y = p.y - h;
      for (let k = 0; k < 8; k++) { const hit = boxes.current.find((b) => Math.abs(b.x - p.x) < (b.w + w) / 2 + 3 && Math.abs(b.y - y) < (b.h + h) / 2 + 2); if (!hit) break; y = hit.y - (hit.h + h) / 2 - 3; }
      boxes.current.push({ x: p.x, y, w, h });
      el.style.transform = `translate(${(p.x - w / 2).toFixed(1)}px,${(y - h / 2).toFixed(1)}px)`;
      el.style.visibility = p.z < 1 ? 'visible' : 'hidden';
    }
  });
  return null;
}
/** Hors du Canvas : contenu des étiquettes */
export function Labels({ units, host }: { units: Placed[]; host: RefObject<HTMLDivElement | null> }) {
  const res = useApp((s) => s.result), sel = useApp((s) => s.selected), select = useApp((s) => s.select);
  return (
    <div ref={host} className="labels3d">
      {units.map((u) => {
        const r = res?.nodes[u.id], T = r?.visual.T, level = r?.alerts.some((a) => a.level === 'critique') ? 'critique' : r?.alerts.some((a) => a.level === 'attention') ? 'attention' : '';
        return <button key={u.id} data-id={u.id} type="button" className={`tag3d ${sel?.kind === 'node' && sel.id === u.id ? 'sel' : ''} ${level}`} onClick={() => select({ kind: 'node', id: u.id })}><b>{u.name}</b>{T?.length && !r?.alerts.some((a) => a.code === 'ARRET') ? <span>{show(T[T.length - 1], 'temperature')}</span> : null}</button>;
      })}
    </div>
  );
}
