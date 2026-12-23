import { describe, expect, it } from 'vitest';
import { compounds, customCompound } from '../compounds';
import { reactionsOf } from '../reactions';
import type { Params, ReactionSpec } from '../schema';
import { solveSteady } from '../solverSteady';
import { flowOf, gasComp, metric, power, sheet } from './helpers';

const closed = (r: ReturnType<typeof solveSteady>, tol = 1e-7) => { expect(r.balance.errM).toBeLessThan(tol); expect(r.balance.errH).toBeLessThan(tol); };

describe('réacteur piston', () => {
  it('Examen 2017-18.pdf : chloration du benzène A + 3B = C, X = 0,2 pour V = 1,977 m³', () => {
    const comps = [gasComp('A', 'C6H6'), gasComp('B', 'Cl2'), customCompound('C', 'C', { kind: 'gaz', cpGas: [30, 0, 0, 0], cpLiq: [30, 0, 0, 0], henry: { H298: 1e9, dHsol: 0 }, M: 0.078114 + 3 * 0.0709 }), gasComp('N', 'N2')];
    const D = 0.5, L = 1.977 / ((Math.PI * D * D) / 4);
    const r = solveSteady(sheet(comps, [power('r', { A: -1, B: -3, C: 1 }, 0.01, { A: 1, B: 1 }, { phase: 'G' })],
      [['f', 'feed', { T: 800, P: 1e5, flows: { A: 1, B: 5, N: 4 } }], ['p', 'pfr', { L, D, mode: 'isotherme', Tset: 800, phase: 'G' }], ['s', 'product']], ['f.out>p.in', 'p.out>s.in']));
    expect(flowOf(r, 'e1', 'C')).toBeCloseTo(0.2, 3);
    closed(r, 1e-3);
  });
  it('adiabatique : la température suit l\'enthalpie de réaction, bilans fermés', () => {
    const r = solveSteady(sheet(compounds('eau', 'oxyde_propylene', 'propylene_glycol', 'methanol'), reactionsOf('hydratation_op'),
      [['f', 'feed', { T: 305, P: 5e5, flows: { eau: 100, oxyde_propylene: 5, methanol: 9 }, phase: 'L' }], ['p', 'pfr', { L: 20, D: 0.35, mode: 'adiabatique', phase: 'L' }], ['s', 'product']], ['f.out>p.in', 'p.out>s.in']));
    expect(metric(r, 'p', 'X')).toBeGreaterThan(0.3); closed(r);
  });
});

const gasFeed = { T: 520, P: 1e6, flows: { co: 0.35, h2: 6, n2: 5.5 } };
const bedOf = (p: Params) => solveSteady(sheet(compounds('co', 'h2', 'n2', 'ch4', 'eau'), reactionsOf('methanation'),
  [['f', 'feed', gasFeed], ['b', 'fixed_bed', { L: 3, D: 0.03, nt: 60, Tc: 520, U: 120, ...p }], ['s', 'product']], ['f.out>b.in', 'b.out>s.in']));
describe('lit fixe', () => {
  it('point chaud interne, qui se déplace vers la sortie quand le front de désactivation avance', () => {
    const a = bedOf({}), b = bedOf({ deact: 0.3 });
    console.log('lit fixe', ['X', 'Thot', 'zhot', 'dP', 'dTr'].map((k) => [k, metric(a, 'b', k), metric(b, 'b', k)]));
    expect(metric(a, 'b', 'Thot')).toBeGreaterThan(535);
    expect(metric(b, 'b', 'zhot')).toBeGreaterThan(metric(a, 'b', 'zhot') + 0.5);
    expect(metric(a, 'b', 'dP')).toBeGreaterThan(0); closed(a); closed(b);
  });
  it('une zone morte réduit la conversion', () => { expect(metric(bedOf({ dead: 0.4, L: 0.6 }), 'b', 'X')).toBeLessThan(metric(bedOf({ L: 0.6 }), 'b', 'X')); });
});

describe('polymérisation semi-continue', () => {
  it('TD 2.pdf : conversion limite d\'une polymérisation radicalaire, 40 % puis 80 % avec un facteur 9,93 sur l\'amorceur', () => {
    const c = (id: string, M: number) => customCompound(id, id, { M, rhoLiq: 1000 });
    // f·kp²/(kd·kt) choisi pour X∞ = 0,40 avec [Am]0 = 10 mol/m³
    const kd = 1e-3, kt = 1e4, f = 0.5, kp = Math.sqrt((0.510826 ** 2 * kd * kt) / (4 * f * 10)), k = (k0: number) => ({ k0, Ea: 0 });
    const run = (mono: number, am: number) => {
      const comps = [c('Mo', 0.05), c('Po', 0.05), c('Am', 0.05), c('Re', 0.05), c('So', 0.05)], tot = 20000, rx: ReactionSpec[] = [
        { id: 'p', name: 'p', stoich: { Mo: -1, Po: 1 }, dHr: 0, phase: 'L', kinetics: { type: 'polymerisation', monomer: 'Mo', polymer: 'Po', initiator: 'Am', f, kd: k(kd), kp: k(kp), kt: k(kt), gel: 0 } }, power('d', { Am: -1, Re: 1 }, kd, { Am: 1 })];
      const T = 20001, q = (v: number) => v / T; // lot de 1 m³
      return solveSteady(sheet(comps, rx, [['f', 'feed', { flows: { Mo: q(mono), Am: q(am), So: q(tot - mono - am) * 0.999 }, phase: 'L' }], ['g', 'feed', { flows: { So: q(tot) * 0.001 }, phase: 'L' }], ['r', 'semi_batch', { V: 2, tDose: 1, tHold: 20000, mode: 'isotherme', Tset: 298.15 }], ['s', 'product']], ['f.out>r.charge', 'g.out>r.dose', 'r.out>s.in']));
    };
    expect(metric(run(2000, 10), 'r', 'X')).toBeCloseTo(0.4, 2);
    expect(metric(run(4000, 10), 'r', 'X')).toBeCloseTo(0.4, 2);
    const hi = run(2000, 99.3);
    expect(metric(hi, 'r', 'X')).toBeCloseTo(0.8, 2); closed(hi, 1e-4);
  });
});

describe('lit fluidisé et bioréacteur', () => {
  it('le court-circuit par les bulles limite la conversion', () => {
    const run = (D: number) => solveSteady(sheet(compounds('co', 'h2', 'n2', 'ch4', 'eau'), reactionsOf('methanation'), [['f', 'feed', gasFeed], ['b', 'fluidized_bed', { D, H: 1, mode: 'isotherme', Tset: 620 }], ['s', 'product']], ['f.out>b.in', 'b.out>s.in']));
    const r = run(0.6), g = run(0.35);
    console.log('fluidisé', ['X', 'u', 'umf', 'ut', 'db', 'by', 'dP'].map((k) => [k, metric(r, 'b', k), metric(g, 'b', k)]));
    expect(metric(r, 'b', 'X')).toBeLessThan(1 - metric(r, 'b', 'by') + 1e-9); expect(metric(g, 'b', 'u')).toBeGreaterThan(metric(r, 'b', 'u')); closed(r);
  });
  const bio = (q: number, p: Params = {}) => solveSteady(sheet(compounds('eau', 'substrat', 'biomasse', 'nh3', 'o2', 'n2', 'co2'), reactionsOf('croissance_aerobie'),
    [['f', 'feed', { T: 298.15, flows: { eau: 30 * q, substrat: 0.02 * q, nh3: 0.03 * q, biomasse: 1e-6 }, phase: 'L' }], ['a', 'feed', { T: 298.15, flows: { o2: 0.63, n2: 2.37 } }], ['b', 'bioreactor', { V: 10, ...p }], ['s', 'product'], ['e', 'product']], ['f.out>b.liq', 'a.out>b.gaz', 'b.out>s.in', 'b.event>e.in']));
  it('chémostat : µ = D, limitation par l\'oxygène à faible agitation, lessivage à fort débit', () => {
    const r = bio(1), slow = bio(1, { rpm: 0.4 }), fast = bio(5);
    console.log('bio', ['X', 'Cx', 'dO', 'kLa', 'D', 'mu', 'Q', 'PV'].map((k) => [k, metric(r, 'b', k), metric(slow, 'b', k), metric(fast, 'b', k)]));
    expect(metric(r, 'b', 'mu')).toBeCloseTo(metric(r, 'b', 'D'), 6); expect(metric(r, 'b', 'X')).toBeGreaterThan(0.9); closed(r);
    expect(slow.alerts.some((a) => a.code === 'LIMITATION_O2')).toBe(true); expect(fast.alerts.some((a) => a.code === 'LESSIVAGE')).toBe(true);
  });
});
