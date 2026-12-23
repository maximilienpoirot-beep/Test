import { describe, expect, it } from 'vitest';
import { compounds, customCompound } from '../compounds';
import { FlowsheetSchema } from '../schema';
import { solveSteady } from '../solverSteady';
import { effectiveness } from '../units/hxCore';
import { flowOf, metric, power, sheet } from './helpers';

const ab = [customCompound('A', 'A', { M: 0.1, rhoLiq: 1000 }), customCompound('B', 'B', { M: 0.1, rhoLiq: 1000 })];

describe('blocs unitaires', () => {
  it('RPA isotherme ordre 1 : X = kτ/(1+kτ)', () => {
    for (const k of [1e-4, 1e-3, 0.05]) {
      const fs = sheet(ab, [power('r', { A: -1, B: 1 }, k, { A: 1 }, { dHr: -50000 })],
        [['f', 'feed', { flows: { A: 10 } }], ['r', 'cstr', { V: 1, mode: 'isotherme', Tset: 298.15 }], ['p', 'product']], ['f.out>r.in', 'r.out>p.in']);
      const r = solveSteady(fs), tau = 1 / (10 * 0.1 / 1000), X = (k * tau) / (1 + k * tau);
      expect(metric(r, 'r', 'X')).toBeCloseTo(X, 9);
      expect(r.nodes.r.errM).toBeLessThan(1e-9); expect(r.nodes.r.errH).toBeLessThan(1e-9);
      // Isotherme à 298 K : la chaleur évacuée est celle de la réaction
      expect(r.nodes.r.Q).toBeCloseTo(-10 * X * 50000, 3);
    }
  });
  it('RPA réversible : tend vers Keq pour un grand volume', () => {
    const fs = sheet(ab, [power('r', { A: -1, B: 1 }, 1, { A: 1 }, { Keq: 3 })],
      [['f', 'feed', { flows: { A: 10 } }], ['r', 'cstr', { V: 1000, mode: 'isotherme', Tset: 298.15 }], ['p', 'product']], ['f.out>r.in', 'r.out>p.in']);
    const r = solveSteady(fs);
    expect(flowOf(r, 'e1', 'B') / flowOf(r, 'e1', 'A')).toBeCloseTo(3, 3);
  });
  it('réactions en série A -> B -> C : solution analytique du RPA', () => {
    const abc = [...ab, customCompound('C', 'C', { M: 0.1, rhoLiq: 1000 })];
    const fs = sheet(abc, [power('r1', { A: -1, B: 1 }, 2e-3, { A: 1 }), power('r2', { B: -1, C: 1 }, 1e-3, { B: 1 })],
      [['f', 'feed', { flows: { A: 10 } }], ['r', 'cstr', { V: 1, mode: 'isotherme', Tset: 298.15 }], ['p', 'product']], ['f.out>r.in', 'r.out>p.in']);
    const r = solveSteady(fs), a = 10 / (1 + 2), b = (a * 2) / (1 + 1);
    expect(flowOf(r, 'e1', 'A')).toBeCloseTo(a, 6); expect(flowOf(r, 'e1', 'B')).toBeCloseTo(b, 6);
  });
  it('RPA adiabatique exothermique : T = T0 + X·ΔTad', () => {
    const fs = sheet(ab, [power('r', { A: -1, B: 1 }, 1e6, { A: 1 }, { Ea: 60000, dHr: -9000 })],
      [['f', 'feed', { flows: { A: 10 }, T: 298.15 }], ['r', 'cstr', { V: 1, mode: 'adiabatique' }], ['p', 'product']], ['f.out>r.in', 'r.out>p.in']);
    const r = solveSteady(fs), X = metric(r, 'r', 'X');
    expect(r.streams.e1.T).toBeCloseTo(298.15 + (X * 9000) / 180, 6);
    expect(r.nodes.r.errH).toBeLessThan(1e-9);
  });
  it('RPA à multiplicité : trois régimes permanents détectés', () => {
    const rx = [power('r', { A: -1, B: 1 }, 3e8, { A: 1 }, { Ea: 85000, dHr: -40000 })];
    const mk = (branch: string) => solveSteady(sheet(ab, rx, [['f', 'feed', { flows: { A: 10 }, T: 300 }], ['r', 'cstr', { V: 1, mode: 'refroidi', UA: 500, Tc: 300, branch, phase: 'L' }], ['p', 'product']], ['f.out>r.in', 'r.out>p.in']));
    const lo = mk('eteint'), hi = mk('allume');
    expect(lo.alerts.some((a) => a.code === 'MULTIPLICITE')).toBe(true);
    expect(hi.streams.e1.T).toBeGreaterThan(lo.streams.e1.T + 50);
    for (const r of [lo, hi]) expect(r.balance.errH).toBeLessThan(1e-6);
  });
  it('échangeur double tube : ε-NUT analytique, contre-courant > co-courant', () => {
    const run = (config: string) => solveSteady(sheet(compounds('eau'), [], [
      ['h', 'feed', { flows: { eau: 20 }, T: 363.15, P: 3e5 }], ['c', 'feed', { flows: { eau: 40 }, T: 288.15, P: 3e5 }],
      ['x', 'hx_double_pipe', { config, uMode: 'impose', U: 1000, L: 20, Di: 0.05 }], ['p1', 'product'], ['p2', 'product'],
    ], ['h.out>x.hin', 'c.out>x.cin', 'x.hout>p1.in', 'x.cout>p2.in']));
    const UA = 1000 * Math.PI * 0.05 * 20, NTU = UA / (20 * 75.3), eps: number[] = [];
    for (const cfg of ['contre', 'co'] as const) {
      const r = run(cfg), Q = metric(r, 'x', 'Q'), e = Q / (20 * 75.3 * 75);
      expect(e).toBeCloseTo(effectiveness(cfg, NTU, 0.5), 5);
      expect(r.balance.errH).toBeLessThan(1e-9);
      eps.push(e);
    }
    expect(eps[0]).toBeGreaterThan(eps[1]);
  });
  it('condensation dans un échangeur : bilan exact avec changement de phase', () => {
    const r = solveSteady(sheet(compounds('eau'), [], [
      ['h', 'feed', { flows: { eau: 2 }, T: 390, P: 101325 }], ['c', 'feed', { flows: { eau: 60 }, T: 288.15, P: 3e5 }],
      ['x', 'hx_double_pipe', { uMode: 'impose', U: 1500, L: 20, Di: 0.05 }]], ['h.out>x.hin', 'c.out>x.cin']));
    expect(r.nodes.x.outlets.hout.beta).toBeLessThan(0.5);
    expect(r.nodes.x.errH).toBeLessThan(1e-9);
  });
  it('mélangeur, diviseur, pompe et vanne conservent matière et énergie', () => {
    const r = solveSteady(sheet(compounds('eau', 'ethanol'), [], [
      ['a', 'feed', { flows: { eau: 5 }, T: 300 }], ['b', 'feed', { flows: { ethanol: 3, eau: 1 }, T: 340 }], ['m', 'mixer'],
      ['pu', 'pump_compressor', { Pout: 8e5 }], ['v', 'valve', { Pout: 2e4 }], ['s', 'splitter', { purge: 0.3 }], ['p1', 'product'], ['p2', 'product'],
    ], ['a.out>m.in1', 'b.out>m.in2', 'm.out>pu.in', 'pu.out>v.in', 'v.out>s.in', 's.out1>p1.in', 's.out2>p2.in']));
    expect(r.balance.errM).toBeLessThan(1e-12); expect(r.balance.errH).toBeLessThan(1e-9);
    for (const n of Object.values(r.nodes)) { expect(n.errM).toBeLessThan(1e-9); expect(n.errH).toBeLessThan(1e-9); }
    expect(flowOf(r, 'e6', 'eau') / flowOf(r, 'e4', 'eau')).toBeCloseTo(0.3, 12);
  });
  it('validation Zod : refuse les références inexistantes', () => {
    const fs = sheet(ab, [], [['f', 'feed']], []);
    expect(FlowsheetSchema.safeParse(fs).success).toBe(true);
    expect(FlowsheetSchema.safeParse({ ...fs, edges: [{ id: 'z', source: 'f', sourcePort: 'out', target: 'absent', targetPort: 'in' }] }).success).toBe(false);
    expect(FlowsheetSchema.safeParse({ ...fs, version: 2 }).success).toBe(false);
  });
});
