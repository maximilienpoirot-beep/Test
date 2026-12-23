/** Les pistes « à essayer » du parcours guidé doivent produire l'effet annoncé. */
import { describe, expect, it } from 'vitest';
import type { ParamValue } from '../schema';
import { PRESETS } from '../presets';
import { DynamicSim } from '../solverDynamic';
import { solveSteady } from '../solverSteady';
import { metric } from './helpers';

export function variant(id: string, changes: [node: string, key: string, value: ParamValue][] = []) {
  const p = PRESETS.find((x) => x.id === id);
  if (!p) throw new Error(id);
  const fs = structuredClone(p.flowsheet);
  for (const [n, k, v] of changes) fs.nodes.find((x) => x.id === n)!.params[k] = v;
  return solveSteady(fs);
}
const has = (r: ReturnType<typeof variant>, code: string) => r.alerts.some((a) => a.code === code);

describe('suggestions du parcours', () => {
  it('échangeur : le co-courant échange moins', () => {
    const co = variant('hx', [['E1', 'config', 'co']]);
    expect(metric(co, 'E1', 'Q')).toBeLessThan(metric(variant('hx'), 'E1', 'Q'));
    expect(co.streams.c4.T).toBeLessThan(co.streams.c3.T);
  });
  it('RPA : allumage quand l\'alimentation passe de 24 à 45 °C, extinction si UA augmente', () => {
    expect(metric(variant('cstr'), 'R1', 'T')).toBeLessThan(320);
    const hot = variant('cstr', [['A', 'T', 318.15]]);
    expect(metric(hot, 'R1', 'T')).toBeGreaterThan(345); expect(has(hot, 'EMBALLEMENT')).toBe(true);
    expect(metric(variant('cstr', [['A', 'T', 318.15], ['R1', 'UA', 12000]]), 'R1', 'T')).toBeLessThan(330);
  });
  it('flash : ballon trop étroit -> entraînement', () => {
    expect(has(variant('flash'), 'ENTRAINEMENT')).toBe(false);
    expect(has(variant('flash', [['B1', 'D', 0.4]]), 'ENTRAINEMENT')).toBe(true);
  });
  it('boucle : purge fermée -> accumulation du méthane', () => {
    const r = variant('boucle', [['P1', 'purge', 0]]);
    expect(has(r, 'ACCUMULATION') || has(r, 'RECYCLAGE')).toBe(true);
  });
  it('calandre : chicanes et passes', () => {
    const b = variant('calandre'), more = variant('calandre', [['E1', 'baffles', 20]]), one = variant('calandre', [['E1', 'passes', 1]]);
    expect(metric(more, 'E1', 'U')).toBeGreaterThan(metric(b, 'E1', 'U')); expect(metric(more, 'E1', 'dPc')).toBeGreaterThan(metric(b, 'E1', 'dPc'));
    expect(metric(one, 'E1', 'ut')).toBeLessThan(metric(b, 'E1', 'ut')); expect(metric(one, 'E1', 'F')).toBeGreaterThan(metric(b, 'E1', 'F'));
  });
  it('cascade : la conversion tend vers celle du piston avec N, et tombe à celle d\'un RPA pour N = 1', () => {
    const X = (n: number) => metric(variant('cascade', [['R1', 'N', n]]), 'R1', 'X'), pfr = metric(variant('cascade'), 'R2', 'X');
    expect(X(1)).toBeLessThan(X(3)); expect(X(3)).toBeLessThan(X(10)); expect(X(10)).toBeLessThan(pfr); expect(pfr - X(10)).toBeLessThan(0.3 * (pfr - X(1)));
  });
  it('distillation : reflux, efficacité et diamètre', () => {
    const b = variant('distillation'), hi = variant('distillation', [['C1', 'R', 5]]);
    expect(has(b, 'ENGORGEMENT')).toBe(false); expect(metric(hi, 'C1', 'xD')).toBeGreaterThan(metric(b, 'C1', 'xD')); expect(metric(hi, 'C1', 'flood')).toBeGreaterThan(1);
    expect(metric(variant('distillation', [['C1', 'EM', 0.4]]), 'C1', 'xD')).toBeLessThan(metric(b, 'C1', 'xD'));
    const wide = variant('distillation', [['C1', 'D', 2]]); expect(has(wide, 'PLEURAGE')).toBe(true); expect(metric(wide, 'C1', 'flood')).toBeLessThan(0.5);
  });
  it('polymérisation : panne et froid', () => {
    const b = variant('polymerisation'), cold = variant('polymerisation', [['R1', 'Tc', 333.15]]);
    expect(has(b, 'EMBALLEMENT')).toBe(false); expect(has(variant('polymerisation', [['R1', 'tFail', 7200]]), 'EMBALLEMENT')).toBe(true);
    expect(metric(cold, 'R1', 'accMax')).toBeGreaterThan(2 * metric(b, 'R1', 'accMax')); expect(metric(cold, 'R1', 'MTSR')).toBeGreaterThan(metric(b, 'R1', 'MTSR'));
  });
  it('lit fixe : migration et intensité du point chaud, y compris en dynamique', () => {
    const b = variant('litfixe'); expect(metric(variant('litfixe', [['R1', 'deact', 0.3]]), 'R1', 'zhot')).toBeGreaterThan(metric(b, 'R1', 'zhot') + 0.5);
    expect(metric(variant('litfixe', [['R1', 'U', 60]]), 'R1', 'Thot')).toBeGreaterThan(metric(b, 'R1', 'Thot'));
    const s = new DynamicSim(PRESETS.find((p) => p.id === 'litfixe')!.flowsheet, 'permanent'), z0 = metric(s.snapshot(), 'R1', 'zhot'); let r = s.snapshot(); const t0 = performance.now(); for (let i = 0; i < 80; i++) r = s.step(100);
    console.log('point chaud', z0, metric(r, 'R1', 'zhot'), metric(r, 'R1', 'Thot'), performance.now() - t0); expect(metric(r, 'R1', 'zhot')).toBeGreaterThan(z0 + 0.2);
  });
});
