import { describe, expect, it } from 'vitest';
import { compounds } from '../compounds';
import { checkStoichiometry, molarMass, parseFormula } from '../formula';
import { rachfordRice, Thermo } from '../thermo';

describe('thermodynamique', () => {
  const th = new Thermo(compounds('benzene', 'toluene'));
  it('retrouve les températures d\'ébullition normales', () => {
    for (const c of compounds('eau', 'ethanol', 'methanol', 'acetone', 'benzene', 'toluene', 'cyclohexane', 'acide_acetique', 'acetate_ethyle', 'styrene', 'oxyde_propylene')) {
      const t = new Thermo([c]);
      expect(Math.abs(t.bubbleT([1], 101325) - c.Tb), c.name).toBeLessThan(2);
    }
  });
  it('Rachford-Rice binaire = solution analytique', () => {
    for (const [z, K1, K2] of [[0.5, 2.5, 0.4], [0.3, 4, 0.7], [0.7, 1.6, 0.2]]) {
      const exact = -(z * (K1 - 1) + (1 - z) * (K2 - 1)) / ((K1 - 1) * (K2 - 1));
      expect(rachfordRice([z, 1 - z], [K1, K2])).toBeCloseTo(exact, 12);
    }
  });
  it('flash TP benzène-toluène : équilibre y = Kx et bilans', () => {
    const s = th.streamTP([1, 1], 366, 101325), K = th.K(366, 101325);
    expect(s.beta).toBeGreaterThan(0.05); expect(s.beta).toBeLessThan(0.95);
    const V = s.nV[0] + s.nV[1], L = s.nL[0] + s.nL[1];
    for (const i of [0, 1]) {
      expect(s.nV[i] / V / (s.nL[i] / L)).toBeCloseTo(K[i], 9);
      expect(s.nV[i] + s.nL[i]).toBeCloseTo(1, 12);
    }
  });
  it('points de bulle et de rosée encadrent la zone diphasique', () => {
    const Tb = th.bubbleT([1, 1], 101325), Td = th.dewT([1, 1], 101325);
    expect(Tb).toBeLessThan(Td);
    expect(th.streamTP([1, 1], Tb - 0.01, 101325).beta).toBe(0);
    expect(th.streamTP([1, 1], Td + 0.01, 101325).beta).toBe(1);
  });
  it('flash PH inverse le flash TP, y compris pour un corps pur en ébullition', () => {
    const s = th.streamTP([1, 1], 367, 101325), b = th.streamPH([1, 1], s.H, 101325, 300);
    expect(b.T).toBeCloseTo(367, 6);
    const w = new Thermo(compounds('eau')), Tb = w.bubbleT([1], 101325);
    const mid = w.streamPH([1], w.hL(0, Tb) + 0.3 * w.dHvap(0, Tb), 101325);
    expect(mid.beta).toBeCloseTo(0.3, 5); expect(mid.T).toBeCloseTo(Tb, 5);
    expect(w.dHvap(0, 373.15)).toBeCloseTo(40660, 0);
  });
  it('formules : masses molaires et bilan élémentaire', () => {
    expect(molarMass('H2O')).toBeCloseTo(0.018015, 6);
    expect(parseFormula('Ca(OH)2')).toEqual({ Ca: 1, O: 2, H: 2 });
    expect(parseFormula('Xx2')).toBeNull();
    const c = compounds('benzene', 'h2', 'cyclohexane');
    expect(checkStoichiometry({ benzene: -1, h2: -3, cyclohexane: 1 }, c)).toMatchObject({ ok: true, elements: {} });
    expect(checkStoichiometry({ benzene: -1, h2: -2, cyclohexane: 1 }, c).ok).toBe(false);
  });
});
