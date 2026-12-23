/** Les pistes « à essayer » du parcours guidé doivent produire l'effet annoncé. */
import { describe, expect, it } from 'vitest';
import type { ParamValue } from '../schema';
import { PRESETS } from '../presets';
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
});
