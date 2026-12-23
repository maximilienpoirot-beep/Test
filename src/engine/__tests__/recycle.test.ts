import { describe, expect, it } from 'vitest';
import { customCompound } from '../compounds';
import { buildPlan } from '../graph';
import { solveSteady } from '../solverSteady';
import { flowOf, gasComp, metric, power, sheet } from './helpers';

// A (gaz) -> B (lourd), I inerte gazeux : réaction, flash, recyclage du gaz avec purge
const comps = [gasComp('A', 'C2H4'), customCompound('B', 'B', { formula: 'C2H4', rhoLiq: 800 }), gasComp('I', 'N2')];
const loop = (purge: number, V = 2) => sheet(comps, [power('r', { A: -1, B: 1 }, 0.02, { A: 1 }, { phase: 'G', dHr: -30000 })], [
  ['f', 'feed', { flows: { A: 1, I: 0.02 }, T: 350, P: 5e5 }], ['m', 'mixer'], ['r', 'cstr', { V, mode: 'isotherme', Tset: 400, phase: 'G' }],
  ['s', 'flash_vl', { T: 300, P: 5e5, D: 2 }], ['d', 'splitter', { purge }], ['pl', 'product'], ['pp', 'product'],
], ['f.out>m.in1', 'm.out>r.in', 'r.out>s.in', 's.vap>d.in', 's.liq>pl.in', 'd.out1>m.in2', 'd.out2>pp.in']);

describe('boucle réaction - séparation - recyclage', () => {
  it('Tarjan trouve le cycle et une seule déchirure', () => {
    const fs = loop(0.05), p = buildPlan(fs.nodes, fs.edges);
    expect(p.cycles).toHaveLength(1); expect(p.cycles[0].sort()).toEqual(['d', 'm', 'r', 's']);
    expect(p.tears).toHaveLength(1); expect(p.order).toHaveLength(7);
  });
  it('avec purge : converge, bilans < 1e-6, l\'inerte sort entièrement', () => {
    for (const purge of [0.5, 0.1, 0.02]) {
      const r = solveSteady(loop(purge));
      expect(r.converged, `purge ${purge}, résidu ${r.residual}`).toBe(true);
      expect(r.balance.errM).toBeLessThan(1e-6); expect(r.balance.errH).toBeLessThan(1e-6);
      expect(flowOf(r, 'e6', 'I') + flowOf(r, 'e4', 'I')).toBeCloseTo(0.02, 7);
    }
  });
  it('fermer la purge augmente la conversion globale mais concentre l\'inerte', () => {
    const a = solveSteady(loop(0.3)), b = solveSteady(loop(0.03));
    expect(flowOf(b, 'e4', 'B')).toBeGreaterThan(flowOf(a, 'e4', 'B'));
    const y = (r: typeof a) => flowOf(r, 'e5', 'I') / r.streams.e5.n.reduce((p, q) => p + q, 0);
    expect(y(b)).toBeGreaterThan(2 * y(a));
    expect(metric(b, 'r', 'X')).toBeGreaterThan(0);
  });
  it('sans purge : l\'accumulation de l\'inerte est diagnostiquée', () => {
    const r = solveSteady(loop(0));
    expect(r.alerts.some((x) => x.code === 'ACCUMULATION' && x.message.includes('« I »'))).toBe(true);
  });
});
