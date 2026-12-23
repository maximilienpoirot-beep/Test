import { describe, expect, it } from 'vitest';
import { compounds } from '../compounds';
import { reactionsOf } from '../reactions';
import { rtdOf, runRtd } from '../rtd';
import type { Params, SimulationResult, UnitType } from '../schema';
import { DynamicSim } from '../solverDynamic';
import { solveSteady } from '../solverSteady';
import { PRESETS } from '../presets';
import { metric, sheet } from './helpers';

const net = (n: number, bypass = 0) => rtdOf('x', { volumes: new Array<number>(n).fill(1 / n), Q: 0.01, bypass, Vtotal: 1 });
describe('distribution des temps de séjour', () => {
  it('cascade de N RPA : aire 1, moyenne V/Q, variance τ²/N, vers le piston quand N augmente', () => {
    for (const n of [1, 2, 5, 20, 100]) {
      const r = net(n);
      expect(r.area).toBeCloseTo(1, 3); expect(r.tMean / 100).toBeCloseTo(1, 2); expect((n * r.variance) / 1e4).toBeCloseTo(1, 1);
    }
    expect(net(200).variance).toBeLessThan(0.01 * net(1).variance);
    // Une seule cuve : E(0) = 1/τ, F(τ) = 1 - 1/e
    const one = net(1), i = one.t.findIndex((t) => t >= 100);
    expect(one.E[0]).toBeCloseTo(0.01, 6); expect(one.F[i]).toBeCloseTo(1 - Math.exp(-one.t[i] / 100), 3);
  });
  it('court-circuit : F(0) égale la fraction qui passe directement, la moyenne reste V/Q', () => { const r = net(1, 0.3); expect(r.F[0]).toBeCloseTo(0.3, 9); expect(r.tMean / 100).toBeCloseTo(1, 2); });
});

const op = (type: UnitType, p: Params, T = 297.15) => sheet(compounds('eau', 'methanol', 'oxyde_propylene', 'propylene_glycol'), reactionsOf('hydratation_op'),
  [['f', 'feed', { T, P: 5e5, flows: { oxyde_propylene: 5.42, methanol: 9.06, eau: 101.1 }, phase: 'L' }], ['r', type, { V: 1.136, P: 5e5, UA: 2110, Tc: 302.6, phase: 'L', ...p }], ['s', 'product']], ['f.out>r.in', 'r.out>s.in']);
const settle = (s: DynamicSim, dt: number, n: number) => { let r: SimulationResult = s.snapshot(), worst = 0; for (let i = 0; i < n; i++) { r = s.step(dt); worst = Math.max(worst, r.balance.errM, r.balance.errH); } return { r, worst }; };

describe('solveur dynamique', () => {
  it('RPA : le démarrage à froid rejoint le régime permanent, bilans fermés à chaque instant', () => {
    const fs = op('cstr', { branch: 'eteint' }), ss = solveSteady(fs), { r, worst } = settle(new DynamicSim(fs, 'froid'), 60, 260);
    expect(metric(r, 'r', 'T')).toBeCloseTo(metric(ss, 'r', 'T'), 1); expect(worst).toBeLessThan(1e-6);
  });
  it('traceur : le signal de sortie d\'une cascade redonne le temps de passage', () => {
    const fs = op('cstr_cascade', { N: 4, UA: 0, mode: 'isotherme', Tset: 298.15 }), s = new DynamicSim(fs, 'permanent'), tau = metric(solveSteady(fs), 'r', 'tau');
    expect(s.inject('r')).toEqual(['r']);
    let m0 = 0, m1 = 0;
    const dt = tau / 40;
    for (let i = 0; i < 200; i++) { const r = s.step(dt), c = r.streams.e1.n[r.compIds.indexOf('traceur')]; m0 += c; m1 += c * s.t; }
    expect(m1 / m0 / runRtd(fs)[0].tMean).toBeCloseTo(1, 1);
  });
  it('lit fixe : le démarrage atteint un point chaud, bilan d\'énergie fermé', () => {
    const fs = sheet(compounds('co', 'h2', 'n2', 'ch4', 'eau'), reactionsOf('methanation'), [['f', 'feed', { T: 520, P: 1e6, flows: { co: 0.35, h2: 6, n2: 5.5 } }], ['b', 'fixed_bed', { L: 3, D: 0.03, nt: 60, Tc: 520, U: 120 }], ['s', 'product']], ['f.out>b.in', 'b.out>s.in']);
    const s = new DynamicSim(fs, 'froid'), h = s.horizon(), t0 = performance.now(), { r, worst } = settle(s, h / 60, 60);
    console.log('lit fixe dyn', h, metric(r, 'b', 'Thot'), metric(solveSteady(fs), 'b', 'Thot'), worst, performance.now() - t0);
    expect(metric(r, 'b', 'Thot')).toBeGreaterThan(560); expect(worst).toBeLessThan(1e-6);
  });
  it('polymérisation semi-continue : le lot suivi en dynamique s\'emballe après la panne, comme le lot intégré d\'un bloc', () => {
    const fs = structuredClone(PRESETS.find((p) => p.id === 'polymerisation')!.flowsheet); fs.nodes.find((n) => n.id === 'R1')!.params.tFail = 7200;
    const { r, worst } = settle(new DynamicSim(fs, 'permanent'), 216, 100), ss = solveSteady(fs);
    expect(worst).toBeLessThan(1e-6); expect(metric(r, 'R1', 'T')).toBeGreaterThan(500); expect(metric(r, 'R1', 'T') / metric(ss, 'R1', 'T')).toBeCloseTo(1, 1);
  });
  it.each([['cascade', ['R1', 'R2'], 'X', 0.01], ['cstr', ['R1'], 'T', 0.5], ['litfixe', ['R1'], 'Thot', 8]] as const)('scénario %s : partie du régime permanent, la dynamique y reste', (id, units, key, tol) => {
    const fs = structuredClone(PRESETS.find((p) => p.id === id)!.flowsheet); if (id === 'litfixe') fs.nodes.find((n) => n.id === 'R1')!.params.kd = 0;
    const s = new DynamicSim(fs, 'permanent'), ss = solveSteady(fs), h = s.horizon(), { r } = settle(s, h / 100, 100);
    for (const u of units) { console.log('maintien', id, u, metric(ss, u, key), metric(r, u, key), metric(ss, u, 'zhot'), metric(r, u, 'zhot')); expect(Math.abs(metric(r, u, key) - metric(ss, u, key))).toBeLessThan(tol); }
  });
  it('encrassement et filtration : l\'état lent évolue', () => {
    const f = sheet(compounds('eau', 'solide'), [], [['f', 'feed', { P: 4e5, flows: { eau: 30, solide: 0.2 }, phase: 'L' }], ['x', 'filter', { S: 3 }], ['a', 'product'], ['b', 'product']], ['f.out>x.in', 'x.filtrat>a.in', 'x.gateau>b.in']);
    const s = new DynamicSim(f, 'permanent'), q0 = metric(settle(s, 5, 1).r, 'x', 'q'), { r, worst } = settle(s, 60, 10);
    expect(metric(r, 'x', 'q')).toBeLessThan(q0); expect(worst).toBeLessThan(1e-6);
  });
  it.each(PRESETS.map((p) => [p.id, p] as const))('scénario %s : pas d\'erreur, bilans fermés, calcul fluide', (_i, p) => {
    for (const m of ['permanent', 'froid'] as const) {
      const s = new DynamicSim(p.flowsheet, m), h = s.horizon() || 100, t0 = performance.now(), { r, worst } = settle(s, h / 400, 40), ms = (performance.now() - t0) / 40;
      console.log(p.id, m, 'horizon', h, 'écart', worst, 'ms/pas', ms.toFixed(1), s.info().dynamic);
      expect(r.alerts.filter((a) => a.code === 'ERREUR' || a.code === 'RAIDE')).toEqual([]); expect(worst).toBeLessThan(1e-5); expect(ms).toBeLessThan(150);
    }
  });
});
