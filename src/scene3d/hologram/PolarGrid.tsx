/** Grille polaire au sol : cercles tous les 2 m, axes tous les 30°, onde lente. Repère d'échelle, sans signification physique. */
import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { reduced } from '../parts';
import { HOLO } from './theme';

const vertexShader = 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const fragmentShader = `
uniform vec3 uColor; uniform float uTime; uniform float uR; varying vec2 vP;
float line(float x, float w) { float d = abs(fract(x - 0.5) - 0.5) / fwidth(x); return 1.0 - smoothstep(w, w + 1.0, d); }
void main() {
  float r = length(vP), th = atan(vP.y, vP.x) / 6.2831853;
  float rings = 0.30 * line(r / 2.0, 0.2) + 0.35 * line(r / 10.0, 0.6);
  float d = abs(fract(th * 12.0 - 0.5) - 0.5) / 12.0 * 6.2831853 * r;
  float rays = r > 2.0 ? 0.22 * (1.0 - smoothstep(0.0, fwidth(r) * 1.5 + 0.004, d)) : 0.0;
  float w = r - mod(uTime * 5.0, uR), wave = uTime > 0.0 ? 0.16 * smoothstep(-5.0, 0.0, w) * step(w, 0.0) : 0.0;
  float a = (rings + rays + wave) * (1.0 - smoothstep(uR * 0.45, uR, r));
  gl_FragColor = vec4(uColor, a);
  #include <colorspace_fragment>
}`;
export function PolarGrid({ radius }: { radius: number }) {
  const m = useMemo(() => new THREE.ShaderMaterial({ vertexShader, fragmentShader, transparent: true, depthWrite: false, uniforms: { uColor: { value: new THREE.Color(HOLO.cyan) }, uTime: { value: 0 }, uR: { value: 1 } } }), []);
  m.uniforms.uR.value = radius;
  useFrame((_, dt) => { if (!reduced) m.uniforms.uTime.value += Math.min(dt, 0.05); });
  return <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.005, 0]} material={m} raycast={() => null}><planeGeometry args={[2 * radius, 2 * radius]} /></mesh>;
}
