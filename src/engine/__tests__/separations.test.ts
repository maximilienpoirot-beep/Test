import { describe, expect, it } from 'vitest';
import { compounds, customCompound } from '../compounds';
import type { Params, StreamState } from '../schema';
import { solveSteady } from '../solverSteady';
import { fairFlooding } from '../units/distillation';
import { gpdcFlooding } from '../units/packed';
import { filtrationLaw } from '../units/mechanical';
import { flowOf, metric, sheet } from './helpers';

type R = ReturnType<typeof solveSteady>;
const closed = (r: R, tol = 1e-8) => { expect(r.balance.errM).toBeLessThan(tol); expect(r.balance.errH).toBeLessThan(tol); };
const dry = (s: StreamState, r: R, id: string, M: number) => (s.n[r.compIds.indexOf(id)] * M) / s.m;
const eau = 0.018015;

describe('distillation', () => {
  const col = (p: Params = {}) => solveSteady(sheet(compounds('benzene', 'toluene'), [], [['f', 'feed', { T: 365, flows: { benzene: 10, toluene: 10 }, phase: 'L' }], ['c', 'distillation_trays', { N: 20, feed: 10, R: 2.5, dF: 0.5, EM: 0.7, D: 1.4, ...p }], ['d', 'product'], ['b', 'product']], ['f.out>c.in', 'c.dist>d.in', 'c.res>b.in']));
  it('benzène-toluène : bilans fermés, pureté croissante avec le reflux, engorgement à petit diamètre', () => {
    const r = col(), hi = col({ R: 5 }), small = col({ D: 0.7 });
    console.log('colonne', ['xD', 'xB', 'flood', 'Fr', 'Qb', 'Qc', 'Ttop', 'Tbot', 'alpha', 'Nmin', 'EOC', 'dP'].map((k) => [k, metric(r, 'c', k)]));
    expect(metric(r, 'c', 'xD')).toBeGreaterThan(0.93); expect(metric(hi, 'c', 'xD')).toBeGreaterThan(metric(r, 'c', 'xD')); closed(r); closed(hi);
    expect(small.alerts.some((a) => a.code === 'ENGORGEMENT' && a.level === 'critique')).toBe(true);
  });
  it('étages théoriques à fort reflux : retrouve le nombre minimal de Fenske', () => {
    const r = col({ N: 8, feed: 4, R: 400, EM: 1, D: 14 });
    // 8 plateaux + rebouilleur = 9 étages à reflux quasi total
    expect(metric(r, 'c', 'Nmin')).toBeGreaterThan(8.4); expect(metric(r, 'c', 'Nmin')).toBeLessThan(9.6);
  });
  it('Fair : la capacité baisse quand F_LG augmente et quand l\'espacement diminue', () => {
    expect(fairFlooding(0.1, 0.5, 800, 3)).toBeGreaterThan(fairFlooding(0.5, 0.5, 800, 3)); expect(fairFlooding(0.1, 0.6, 800, 3)).toBeGreaterThan(fairFlooding(0.1, 0.3, 800, 3));
  });
});
describe('colonne garnie', () => {
  it('TPE1 - Colonne à garnissage.xlsx : ordonnées d\'engorgement mesurées', () => { for (const [x, y] of [[0.0996, 0.10617], [0.1457, 0.0848], [0.2274, 0.0633]]) expect(gpdcFlooding(x) / y).toBeCloseTo(1, 1); });
  it('absorption d\'ammoniac dans l\'eau : Kremser, bilans, engorgement', () => {
    const run = (p: Params = {}) => solveSteady(sheet(compounds('eau', 'n2', 'nh3'), [], [['g', 'feed', { T: 298.15, flows: { n2: 20, nh3: 0.6 } }], ['l', 'feed', { T: 293.15, flows: { eau: 45 } }], ['c', 'packed_column', { D: 0.9, Z: 5, ...p }], ['a', 'product'], ['b', 'product']], ['g.out>c.gin', 'l.out>c.lin', 'c.gout>a.in', 'c.lout>b.in'])), r = run();
    console.log('garnie', ['eta', 'Aabs', 'flood', 'NET', 'u', 'dP', 'T'].map((k) => [k, metric(r, 'c', k)]));
    expect(metric(r, 'c', 'eta')).toBeGreaterThan(0.8); closed(r); expect(metric(run({ Z: 2 }), 'c', 'eta')).toBeLessThan(metric(r, 'c', 'eta'));
    expect(run({ D: 0.45 }).alerts.some((a) => a.code === 'ENGORGEMENT')).toBe(true);
  });
});
describe('séparations mécaniques', () => {
  it('décanteur : la récupération suit la taille des gouttes', () => {
    const run = (d32: number) => solveSteady(sheet(compounds('eau', 'huile'), [], [['f', 'feed', { flows: { eau: 200, huile: 2 }, phase: 'L' }], ['d', 'decanter_ll', { d32 }], ['a', 'product'], ['b', 'product']], ['f.out>d.in', 'd.leger>a.in', 'd.lourd>b.in'])), r = run(1.5e-4), fine = run(3e-5);
    console.log('décanteur', metric(r, 'd', 'eta'), metric(fine, 'd', 'eta'), metric(r, 'd', 'ts'));
    expect(metric(r, 'd', 'eta')).toBeGreaterThan(metric(fine, 'd', 'eta')); closed(r); expect(flowOf(r, 'e2', 'eau')).toBeCloseTo(200, 6);
  });
  it('hydrocyclone : récupération entre le partage du liquide et 1', () => {
    const r = solveSteady(sheet(compounds('eau', 'solide'), [], [['f', 'feed', { P: 3.5e5, flows: { eau: 220, solide: 5 }, phase: 'L' }], ['h', 'hydrocyclone', {}], ['a', 'product'], ['b', 'product']], ['f.out>h.in', 'h.over>a.in', 'h.under>b.in']));
    console.log('cyclone', ['eta', 'd50', 'dP', 'Rf', 'cu', 'm', 'vi'].map((k) => [k, metric(r, 'h', k)]));
    expect(metric(r, 'h', 'eta')).toBeGreaterThan(metric(r, 'h', 'Rf')); expect(metric(r, 'h', 'eta')).toBeLessThan(1); closed(r);
  });
  it('TP - Filtration : pente 6,46e5 s/m⁶ et ordonnée 2,12e4 s/m³ avec α = 1,67e11 m/kg et Rs = 9,02e10 1/m', () => {
    const { a, b } = filtrationLaw(1e-3, 1.67e11, 5, 4 * 0.038, 2.8e4, 9.02e10);
    expect(a / 6.46e5).toBeCloseTo(1, 1); expect(b / 2.12e4).toBeCloseTo(1, 1);
  });
  it('filtre-presse : bilans et surcharge détectée', () => {
    const run = (S: number, mode = 'presse') => solveSteady(sheet(compounds('eau', 'solide'), [], [['f', 'feed', { P: 4e5, flows: { eau: 30, solide: 0.2 }, phase: 'L' }], ['x', 'filter', { S, mode }], ['a', 'product'], ['b', 'product']], ['f.out>x.in', 'x.filtrat>a.in', 'x.gateau>b.in'])), r = run(30);
    console.log('filtre', ['tf', 'tc', 'V', 'e', 'full', 'Qmax', 'W'].map((k) => [k, metric(r, 'x', k)]));
    closed(r); closed(run(30, 'tangentiel')); expect(run(1).alerts.some((a) => a.code === 'CAPACITE')).toBe(true); expect(r.alerts.some((a) => a.code === 'CAPACITE')).toBe(false);
  });
});
describe('évaporateur', () => {
  // Énoncé Exercice Concentration Jus de fruit.pdf : 5 t/h de 20 à 50 % de matière sèche, simple effet, vapeur à 115 °C
  const comps = [...compounds('eau'), customCompound('ms', 'Matière sèche', { M: 0.342, cpLiq: [0.342 * 2530, 0, 0, 0], rhoLiq: 1500 })];
  const run = (steam: number, N = 1) => solveSteady(sheet(comps, [], [['f', 'feed', { T: 293.15, flows: { eau: 4000 / 3600 / eau, ms: 1000 / 3600 / 0.342 }, phase: 'L' }], ['v', 'feed', { T: 388.65, P: 1.69e5, flows: { eau: steam / 3600 / eau }, phase: 'G' }], ['e', 'evaporator_multi_effect', { N, Pn: 25000, bpe: 3 }], ['a', 'product'], ['b', 'product'], ['c', 'product']], ['f.out>e.in', 'v.out>e.vapc', 'e.conc>a.in', 'e.buee>b.in', 'e.cond>c.in']));
  it('Enoncé Exercice Concentration Jus de fruit.pdf : 50 % de matière sèche à 3 % près, à puissance de chauffe égale', () => {
    // Corrigé : 3448 kg/h avec condensats à 100 °C. Le modèle les sort à saturation (115 °C) : même puissance avec (2200 + 4,18·15)/2216 fois plus de vapeur
    const r = run((3448 * (2200 + 4.18 * 15)) / 2216), x = dry(r.streams.e2, r, 'ms', 0.342);
    console.log('jus', x, metric(r, 'e', 'ev') * 3600, metric(r, 'e', 'T') - 273.15);
    expect(Math.abs(x / 0.5 - 1)).toBeLessThan(0.03); closed(r);
  });
  it('trois effets évaporent bien plus qu\'un seul avec la même vapeur', () => { const r = run(1300, 3); expect(metric(r, 'e', 'eco')).toBeGreaterThan(2 * metric(run(1300), 'e', 'eco')); closed(r); });
});
describe('échangeurs', () => {
  const run = (type: 'hx_shell_tube' | 'hx_plate' | 'reboiler_condenser', p: Params = {}) => solveSteady(sheet(compounds('eau'), [], [['h', 'feed', { T: 363.15, P: 4e5, flows: { eau: 600 } }], ['c', 'feed', { T: 288.15, P: 4e5, flows: { eau: 700 } }], ['x', type, p], ['a', 'product'], ['b', 'product']], ['h.out>x.hin', 'c.out>x.cin', 'x.hout>a.in', 'x.cout>b.in']));
  it('tubes-calandre, plaques et évapo-condenseur : bilans ; les passes multiples perdent en efficacité', () => {
    const a = run('hx_shell_tube', { passes: 1, uMode: 'impose', U: 1200 }), b = run('hx_shell_tube', { passes: 2, uMode: 'impose', U: 1200 }), pl = run('hx_plate'), rc = run('reboiler_condenser'), full = run('hx_shell_tube');
    console.log('éch', ['Q', 'U', 'A', 'dPh', 'dPc', 'ut', 'us'].map((k) => [k, metric(full, 'x', k), metric(pl, 'x', k)]), metric(rc, 'x', 'Q'), metric(rc, 'x', 'Ti'), metric(rc, 'x', 'Pi'));
    expect(metric(b, 'x', 'Q')).toBeLessThan(metric(a, 'x', 'Q')); for (const r of [a, b, pl, rc, full]) closed(r);
    expect(metric(rc, 'x', 'Ti')).toBeGreaterThan(288.15);
  });
  it('aéroréfrigérant et NEP : bilans', () => {
    const r = solveSteady(sheet(compounds('eau'), [], [['h', 'feed', { T: 363.15, flows: { eau: 200 } }], ['x', 'air_cooler', {}], ['a', 'product']], ['h.out>x.in', 'x.out>a.in'])); expect(metric(r, 'x', 'T')).toBeLessThan(363); closed(r);
    const q = solveSteady(sheet(compounds('eau', 'soude', 'acide'), [], [['w', 'feed', { flows: { eau: 60 } }], ['s', 'feed', { flows: { eau: 60, soude: 0.55 }, phase: 'L' }], ['c', 'feed', { flows: { eau: 45, acide: 0.16 }, phase: 'L' }], ['n', 'cip_line', {}], ['o', 'product']], ['w.out>n.eau', 's.out>n.soude', 'c.out>n.acide', 'n.out>o.in']));
    console.log('nep', ['res', 'ro', 'rm', 'u', 'Re', 'Vw', 'Q'].map((k) => [k, metric(q, 'n', k)]), q.alerts.map((z) => z.message)); closed(q);
  });
});
