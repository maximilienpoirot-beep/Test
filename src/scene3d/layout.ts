/** Implantation automatique : positions du PFD vers le sol de l'usine, puis routage orthogonal des tuyauteries. */
import { fullParams } from '../engine/flowsheet';
import type { Flowsheet, UnitType } from '../engine/schema';
import { geometryOf, type Geo, type V3 } from './geometry';

export interface Placed { id: string; type: UnitType; name: string; geo: Geo; x: number; z: number }
export interface Route { id: string; pts: V3[]; length: number }
export interface Plant { units: Placed[]; routes: Route[]; min: V3; max: V3 }
interface Box { a: V3; b: V3; id: string }
type Seg = [V3, V3];

const SCALE = 1 / 40, GAP = 1.5, CLEAR = 0.16;

function place(fs: Flowsheet): Placed[] {
  const u: Placed[] = fs.nodes.map((n) => ({ id: n.id, type: n.type, name: n.name, geo: geometryOf(n.type, fullParams(n)), x: (n.position.x + 34) * SCALE, z: (n.position.y + 37) * SCALE }));
  // Écarte les équipements dont les emprises se recouvrent, sur l'axe de moindre recouvrement
  for (let k = 0; k < 120; k++) {
    let moved = false;
    for (let i = 0; i < u.length; i++) for (let j = i + 1; j < u.length; j++) {
      const a = u[i], b = u[j], ox = (a.geo.w + b.geo.w) / 2 + GAP - Math.abs(a.x - b.x), oz = (a.geo.d + b.geo.d) / 2 + GAP - Math.abs(a.z - b.z);
      if (ox <= 1e-6 || oz <= 1e-6) continue;
      moved = true;
      if (ox < oz) { const s = a.x <= b.x ? 1 : -1; a.x -= (s * ox) / 2; b.x += (s * ox) / 2; }
      else { const s = a.z <= b.z ? 1 : -1; a.z -= (s * oz) / 2; b.z += (s * oz) / 2; }
    }
    if (!moved) break;
  }
  if (u.length) {
    const cx = (Math.min(...u.map((v) => v.x)) + Math.max(...u.map((v) => v.x))) / 2, cz = (Math.min(...u.map((v) => v.z)) + Math.max(...u.map((v) => v.z))) / 2;
    for (const v of u) { v.x -= cx; v.z -= cz; }
  }
  return u;
}

const add = (a: V3, d: V3, k: number): V3 => [a[0] + d[0] * k, a[1] + d[1] * k, a[2] + d[2] * k];
const segLen = (p: V3, q: V3) => Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + Math.abs(p[2] - q[2]);
/** Segments parallèles aux axes : comparaison par boîtes englobantes */
const near = (s: Seg, a: V3, b: V3, m: number) => [0, 1, 2].every((k) => Math.max(s[0][k], s[1][k]) > Math.min(a[k], b[k]) - m && Math.min(s[0][k], s[1][k]) < Math.max(a[k], b[k]) + m);

/** Supprime les points doublons et alignés */
export function simplify(p: V3[]): V3[] {
  const o: V3[] = [];
  for (const q of p) {
    if (o.length && segLen(o[o.length - 1], q) < 1e-6) continue;
    const a = o[o.length - 2], b = o[o.length - 1];
    if (a && b) { const k = [0, 1, 2].filter((i) => Math.abs(a[i] - b[i]) > 1e-9), l = [0, 1, 2].filter((i) => Math.abs(b[i] - q[i]) > 1e-9); if (k.length === 1 && l.length === 1 && k[0] === l[0] && (b[k[0]] - a[k[0]]) * (q[k[0]] - b[k[0]]) > 0) o.pop(); }
    o.push(q);
  }
  return o;
}

function route(a: { p: V3; d: V3 }, b: { p: V3; d: V3 }, boxes: Box[], pipes: Seg[]): V3[] {
  const heights = [...new Set([a.p[1], b.p[1], ...Array.from({ length: 24 }, (_, i) => 0.3 + i * 0.38)])];
  let best: V3[] = [a.p, b.p], score = Infinity;
  for (const sa of [0.45, 0.8, 1.15]) for (const sb of [0.45, 0.8, 1.15]) for (const y of heights) for (const xFirst of [true, false]) {
    const p1 = add(a.p, a.d, sa), q1 = add(b.p, b.d, sb);
    // Un port dirigé vers le haut ne peut pas redescendre à travers l'appareil
    if ((a.d[1] > 0 && y < p1[1] - 1e-6) || (b.d[1] > 0 && y < q1[1] - 1e-6)) continue;
    const p2: V3 = [p1[0], y, p1[2]], q2: V3 = [q1[0], y, q1[2]], c: V3 = xFirst ? [q1[0], y, p1[2]] : [p1[0], y, q1[2]];
    const pts = simplify([a.p, p1, p2, c, q2, q1, b.p]);
    let s = pts.length * 0.9;
    for (let i = 1; i < pts.length; i++) {
      const g: Seg = [pts[i - 1], pts[i]];
      const l = segLen(...g);
      // Les tronçons plus courts qu'un coude donnent des zigzags
      s += l + (l < 0.42 ? 6 : 0);
      // Les amorces touchent forcément leur propre équipement
      if (i > 1 && i < pts.length - 1) for (const x of boxes) if (near(g, x.a, x.b, CLEAR)) s += 40;
      for (const q of pipes) if (near(g, q[0], q[1], CLEAR * 1.6)) s += 12;
    }
    if (s < score) { score = s; best = pts; }
  }
  return best;
}

export function buildPlant(fs: Flowsheet): Plant {
  const units = place(fs), byId = new Map(units.map((u) => [u.id, u]));
  const boxes: Box[] = units.map((u) => ({ id: u.id, a: [u.x - u.geo.w / 2, 0, u.z - u.geo.d / 2], b: [u.x + u.geo.w / 2, u.geo.h, u.z + u.geo.d / 2] }));
  const pipes: Seg[] = [], routes: Route[] = [];
  const port = (id: string, k: string) => { const u = byId.get(id), q = u?.geo.ports[k]; return u && q ? { p: [q.p[0] + u.x, q.p[1], q.p[2] + u.z] as V3, d: q.d } : null; };
  for (const e of fs.edges) {
    const a = port(e.source, e.sourcePort), b = port(e.target, e.targetPort);
    if (!a || !b) continue;
    const pts = route(a, b, boxes, pipes);
    let length = 0;
    for (let i = 1; i < pts.length; i++) { pipes.push([pts[i - 1], pts[i]]); length += segLen(pts[i - 1], pts[i]); }
    routes.push({ id: e.id, pts, length });
  }
  const min: V3 = [-4, 0, -3], max: V3 = [4, 3, 3];
  for (const b of boxes) for (const k of [0, 1, 2]) { min[k] = Math.min(min[k], b.a[k]); max[k] = Math.max(max[k], b.b[k]); }
  return { units, routes, min, max };
}
