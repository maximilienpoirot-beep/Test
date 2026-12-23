/**
 * Habillage holographique : remplace les matériaux de structure (acier, coques, verre) par un matériau de Fresnel et trace les arêtes.
 * Les fluides, lits et bulles gardent leur couleur : elle porte les températures calculées.
 */
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { DARK, GLASS, SHELL, STEEL } from '../parts';
import type { Level } from '../../ui/status';
import { COLOR } from './theme';

const STRUCTURE = new Map<THREE.Material, number>([[STEEL, 0.85], [DARK, 0.6], [SHELL, 1], [GLASS, 0.5]]);
const vertexShader = `
#include <common>
#include <fog_pars_vertex>
varying vec3 vN; varying vec3 vE;
void main() {
  #include <beginnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  #include <project_vertex>
  vN = normalize(transformedNormal); vE = normalize(-mvPosition.xyz);
  #include <fog_vertex>
}`;
const fragmentShader = `
#include <common>
#include <fog_pars_fragment>
uniform vec3 uColor; uniform float uGain;
varying vec3 vN; varying vec3 vE;
void main() {
  float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vE))), 2.2);
  float a = (0.05 + 0.75 * rim) * uGain;
  #ifdef USE_FOG
    a *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
  #endif
  gl_FragColor = vec4(uColor, a);
  #include <colorspace_fragment>
}`;

const cache = new Map<string, THREE.ShaderMaterial>(), lines = new Map<Level, THREE.LineBasicMaterial>(), edges = new WeakMap<THREE.BufferGeometry, THREE.EdgesGeometry>();
function fresnel(level: Level, gain: number) {
  const k = `${level}:${gain}`;
  let m = cache.get(k);
  if (!m) {
    m = new THREE.ShaderMaterial({ vertexShader, fragmentShader, fog: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uColor: { value: new THREE.Color(COLOR[level]) }, uGain: { value: gain } }]) });
    cache.set(k, m);
  }
  return m;
}
function lineMat(level: Level) {
  let m = lines.get(level);
  if (!m) { m = new THREE.LineBasicMaterial({ color: COLOR[level], transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }); lines.set(level, m); }
  return m;
}
function edgesOf(g: THREE.BufferGeometry) { let e = edges.get(g); if (!e) { e = new THREE.EdgesGeometry(g, 28); edges.set(g, e); g.addEventListener('dispose', () => { e?.dispose(); edges.delete(g); }); } return e; }

const ORIG = 'holoOrig', LINE = 'holoLine';
function dress(root: THREE.Object3D, level: Level) {
  const add: [THREE.Mesh, THREE.LineSegments][] = [];
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const mesh = o as THREE.Mesh<THREE.BufferGeometry, THREE.Material>, fresh = STRUCTURE.has(mesh.material), orig = (fresh ? mesh.material : mesh.userData[ORIG]) as THREE.Material | undefined;
    if (!orig) return;
    if (fresh) { mesh.userData[ORIG] = orig; if (!(o instanceof THREE.InstancedMesh) && !mesh.children.some((c) => c.userData[LINE])) { const l = new THREE.LineSegments(edgesOf(mesh.geometry), lineMat(level)); l.userData[LINE] = true; l.raycast = () => {}; add.push([mesh, l]); } }
    const want = fresnel(level, STRUCTURE.get(orig) ?? 1);
    if (mesh.material !== want) mesh.material = want;
    for (const c of mesh.children) if (c.userData[LINE] && c instanceof THREE.LineSegments) c.material = lineMat(level);
  });
  for (const [m, l] of add) m.add(l);
}
function undress(root: THREE.Object3D) {
  const drop: THREE.Object3D[] = [];
  root.traverse((o) => {
    if (o.userData[LINE]) drop.push(o);
    const orig = o.userData[ORIG] as THREE.Material | undefined;
    if (orig && o instanceof THREE.Mesh) { o.material = orig; delete o.userData[ORIG]; }
  });
  for (const o of drop) o.removeFromParent();
}

/** Enveloppe un groupe ; `on` bascule sans reconstruire la géométrie ni toucher aux composants des équipements. */
export function Skin({ on, level, children }: { on: boolean; level: Level; children: ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  useLayoutEffect(() => { const g = ref.current; if (!g || !on) return; dress(g, level); return () => undress(g); }, [on, level]);
  // Les pièces apparues depuis (nombre de cuves, de plateaux…) sont habillées à l'image suivante
  useFrame(() => { if (on && ref.current) dress(ref.current, level); });
  return <group ref={ref}>{children}</group>;
}
