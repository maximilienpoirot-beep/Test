/** Exercices corrigés des annales ENSIC-FITI. Seules les données numériques et les résultats sont repris. */
import { describe, expect, it } from 'vitest';
import { solveSteady } from '../solverSteady';
import { flowOf, gasComp, metric, power, sheet } from './helpers';

describe('annales : réacteurs agités', () => {
  it('Examen 2020-21.pdf : RPA PH3 (4A = B + 6C), 80 % de conversion pour V = 180 L', () => {
    const comps = [gasComp('PH3', 'PH3'), gasComp('P4', 'P4'), gasComp('H2', 'H2'), gasComp('N2', 'N2')];
    // Loi du corrigé : r = k·C_A, avec r_A = 4r (convention r_i = ν_i·r)
    const rx = [power('r', { PH3: -4, P4: 1, H2: 6 }, 6.9e-4, { PH3: 1 }, { phase: 'G' })];
    const run = (V: number) => solveSteady(sheet(comps, rx, [
      ['f', 'feed', { flows: { PH3: 5 / 3600, N2: 10 / 3600 }, T: 1500, P: 5e5, phase: 'G' }],
      ['r', 'cstr', { V, mode: 'isotherme', Tset: 1500, phase: 'G', P: 5e5 }], ['p', 'product']], ['f.out>r.in', 'r.out>p.in']));
    const r = run(0.18);
    expect(metric(r, 'r', 'X')).toBeCloseTo(0.8, 2);
    // Dilatation : Qs = Qe(1 + X) avec X = 0,2 en conversion symétrique
    expect(metric(r, 'r', 'Qs') / (r.streams.e0.QV)).toBeCloseTo(1.2, 2);
  });
  it('Examen 2022-23.pdf : RPA SO2, C(SO3) = 1e-3 mol/L correspond à 40 % de conversion', () => {
    const comps = [gasComp('SO2', 'SO2'), gasComp('O2', 'O2'), gasComp('SO3', 'SO3')];
    const run = (k: number) => solveSteady(sheet(comps, [power('r', { SO2: -2, O2: -1, SO3: 2 }, k, { SO2: 1 }, { phase: 'G' })], [
      ['f', 'feed', { flows: { SO2: 1, O2: 4 }, T: 1000, P: 1e5, phase: 'G' }],
      ['r', 'cstr', { V: 1, mode: 'isotherme', Tset: 1000, phase: 'G', P: 1e5 }], ['p', 'product']], ['f.out>r.in', 'r.out>p.in']));
    // Le sujet ne donne pas de cinétique : on ajuste k pour obtenir la concentration mesurée
    let lo = 1e-4, hi = 10;
    const C = (k: number) => flowOf(run(k), 'e1', 'SO3') / run(k).streams.e1.QV;
    for (let i = 0; i < 40; i++) { const m = Math.sqrt(lo * hi); if (C(m) < 1) lo = m; else hi = m; }
    const r = run(lo);
    expect(metric(r, 'r', 'X')).toBeCloseTo(0.4, 2);
    expect(metric(r, 'r', 'Qs') / r.streams.e0.QV).toBeCloseTo((5 - 0.2) / 5, 2);
  });
});
