/** Évaluateur de réactions multiples. Convention : r est la vitesse d'avancement, r_i = ν_i·r. */
import type { Kinetics, ReactionSpec, StreamState } from './schema';
import { R, TREF, type Thermo } from './thermo';

const arr = (k0: number, Ea: number, T: number) => k0 * Math.exp(-Ea / (R * T));

export interface CompiledReaction {
  spec: ReactionSpec;
  nu: number[];
  dHr: number;
  /** true : vitesse par kg de catalyseur ; false : par m³ de phase */
  catalytic: boolean;
  rate: (C: number[], T: number) => number;
}

/** Keq(T) par Van 't Hoff */
export const keq = (Kref: number, Tref: number, dHr: number, T: number) => Kref * Math.exp((-dHr / R) * (1 / T - 1 / Tref));

function rateFn(k: Kinetics, nu: number[], dHr: number, th: Thermo): (C: number[], T: number) => number {
  const at = (id: string) => th.idx[id] ?? -1;
  const pos = (C: number[], i: number) => (i >= 0 ? Math.max(0, C[i]) : 0);
  const ordered = (orders: Record<string, number>) => Object.entries(orders).filter(([, a]) => a !== 0).map(([id, a]) => ({ i: at(id), a }));
  const product = (list: { i: number; a: number }[], C: number[]) => {
    let p = 1;
    for (const { i, a } of list) {
      const c = pos(C, i);
      if (c <= 0 && a > 0) return 0;
      p *= a === 1 ? c : Math.pow(Math.max(c, 1e-12), a);
    }
    return p;
  };
  switch (k.type) {
    case 'puissance': {
      const fwd = ordered(k.orders), rev = k.reversible;
      // Ordres inverses β = α + ν : seuls compatibles avec l'équilibre ΠC^ν = Keq
      const back = nu.map((v, i) => ({ i, a: v + (fwd.find((f) => f.i === i)?.a ?? 0) })).filter((o) => o.a !== 0);
      return (C, T) => {
        const r = product(fwd, C);
        return arr(k.k0, k.Ea, T) * (rev ? r - product(back, C) / keq(rev.Keq, rev.Tref, dHr, T) : r);
      };
    }
    case 'langmuir': {
      const fwd = ordered(k.orders), ads = k.adsorption.map((a) => ({ ...a, i: at(a.comp) }));
      return (C, T) => {
        let d = 1;
        for (const a of ads) d += a.K0 * Math.exp(-a.dHads / (R * T)) * pos(C, a.i);
        return (arr(k.k0, k.Ea, T) * product(fwd, C)) / Math.pow(d, k.exponent);
      };
    }
    case 'monod': {
      const x = at(k.biomass), s = at(k.substrate), o = k.oxygen ? at(k.oxygen) : -1, p = k.product ? at(k.product) : -1;
      const nuX = nu[x] || 1;
      return (C, T) => {
        const S = pos(C, s);
        let mu = (k.muMax * S) / (k.Ks + S + (k.Ki ? (S * S) / k.Ki : 0) + 1e-30);
        if (o >= 0 && k.KO2 !== undefined) mu *= pos(C, o) / (k.KO2 + pos(C, o) + 1e-30);
        if (p >= 0 && k.Pmax) mu *= Math.max(0, 1 - pos(C, p) / k.Pmax);
        mu *= Math.exp(-(((T - k.Topt) / k.dT) ** 2));
        return (mu * pos(C, x)) / nuX;
      };
    }
    case 'polymerisation': {
      const m = at(k.monomer), ini = at(k.initiator), pol = at(k.polymer);
      return (C, T) => {
        const M = pos(C, m), Pm = pos(C, pol), X = Pm / (M + Pm + 1e-30);
        const kt = arr(k.kt.k0, k.kt.Ea, T) * Math.exp(-k.gel * X);
        // Rp = kp[M]·(f·kd[Am]/kt)^½, AEQS sur les radicaux
        return arr(k.kp.k0, k.kp.Ea, T) * M * Math.sqrt((k.f * arr(k.kd.k0, k.kd.Ea, T) * pos(C, ini)) / kt);
      };
    }
  }
}

export function compileReaction(spec: ReactionSpec, th: Thermo): CompiledReaction {
  const nu = th.zeros();
  for (const [id, v] of Object.entries(spec.stoich)) if (id in th.idx) nu[th.idx[id]] = v;
  return { spec, nu, dHr: spec.dHr, catalytic: spec.kinetics.type === 'langmuir', rate: rateFn(spec.kinetics, nu, spec.dHr, th) };
}

/** Concentrations (mol/m³) dans la phase de réaction ; null si la phase est absente. */
export function concentrations(s: StreamState, phase: 'L' | 'G'): number[] | null {
  const Q = phase === 'L' ? s.QL : s.QV, n = phase === 'L' ? s.nL : s.nV;
  return Q > 0 ? n.map((v) => v / Q) : null;
}

/** Vitesses par m³ de réacteur. wCat : kg de catalyseur par m³ ; phaseFraction : part du volume occupée par la phase. */
export function ratesFromStream(rx: CompiledReaction[], s: StreamState, wCat: number, homogeneousFraction = 1, noSlip = false): number[] {
  const CL = concentrations(s, 'L'), CG = concentrations(s, 'G'), Qt = s.QL + s.QV;
  return rx.map((r) => {
    const C = r.spec.phase === 'L' ? CL : CG;
    if (!C) return 0;
    const hold = noSlip && Qt > 0 ? (r.spec.phase === 'L' ? s.QL : s.QV) / Qt : 1;
    return r.rate(C, s.T) * (r.catalytic ? wCat : homogeneousFraction * hold);
  });
}

/** Enthalpie de réaction à T (Kirchhoff), états de référence liquide/gaz selon la phase. */
export function dHrAt(r: CompiledReaction, T: number, th: Thermo): number {
  let h = r.dHr;
  for (let i = 0; i < th.n; i++) if (r.nu[i]) h += r.nu[i] * (th.hL(i, T) - th.hL(i, TREF));
  return h;
}
