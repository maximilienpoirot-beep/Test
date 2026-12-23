/** Noyau des échangeurs : bilans d'enthalpie locaux, valables aussi avec changement de phase. */
import type { StreamState } from '../schema';
import { findRoot } from '../numerics';
import type { Thermo } from '../thermo';

/** Table T(H) d'un courant à P constante, linéaire par morceaux (exacte si Cp est constant). */
function curve(th: Thermo, s: StreamState, Tother: number): (H: number) => number {
  const NP = 48, H1 = th.streamTP(s.n, Tother, s.P).H, Hs: number[] = [], Ts: number[] = [];
  let g = s.T;
  for (let i = 0; i <= NP; i++) {
    const H = s.H + ((H1 - s.H) * i) / NP;
    const T = i === 0 ? s.T : th.streamPH(s.n, H, s.P, g).T;
    g = T; Hs.push(H); Ts.push(T);
  }
  const dH = (H1 - s.H) / NP;
  return (H) => {
    if (dH === 0) return s.T;
    const u = (H - s.H) / dH, i = Math.min(NP - 1, Math.max(0, Math.floor(u)));
    return Ts[i] + (Ts[i + 1] - Ts[i]) * (u - i);
  };
}

export interface HxOut {
  Q: number;
  hot: StreamState;
  cold: StreamState;
  /** Profils le long de l'appareil, abscisse 0 = entrée chaude */
  x: number[];
  Th: number[];
  Tc: number[];
  eps: number;
  NTU: number;
  Cr: number;
  dTlm: number;
}
export type HxConfig = 'contre' | 'co' | 'passes' | 'croise';

/** ε-NUT analytique ; sert à corriger l'UA des configurations multipasses et croisées. */
export function effectiveness(cfg: HxConfig, NTU: number, Cr: number, shells = 1): number {
  if (NTU <= 0) return 0;
  if (cfg === 'contre') return Math.abs(1 - Cr) < 1e-9 ? NTU / (1 + NTU) : (1 - Math.exp(-NTU * (1 - Cr))) / (1 - Cr * Math.exp(-NTU * (1 - Cr)));
  if (cfg === 'co') return (1 - Math.exp(-NTU * (1 + Cr))) / (1 + Cr);
  if (cfg === 'croise') return 1 - Math.exp((Math.pow(NTU, 0.22) / Math.max(Cr, 1e-9)) * (Math.exp(-Cr * Math.pow(NTU, 0.78)) - 1));
  const g = Math.sqrt(1 + Cr * Cr), n1 = NTU / shells, e = Math.exp(-n1 * g), e1 = 2 / (1 + Cr + (g * (1 + e)) / (1 - e));
  if (shells === 1) return e1;
  if (Math.abs(1 - Cr) < 1e-6) return (shells * e1) / (1 + (shells - 1) * e1);
  const q = Math.pow((1 - e1 * Cr) / (1 - e1), shells);
  return (q - 1) / (q - Cr);
}
/** NUT à contre-courant donnant la même efficacité */
function counterNTU(eps: number, Cr: number): number {
  if (Math.abs(1 - Cr) < 1e-9) return eps / (1 - eps);
  return Math.log((1 - eps * Cr) / (1 - eps)) / (1 - Cr);
}

export function solveHx(th: Thermo, hot: StreamState, cold: StreamState, UA: number, cfg: HxConfig, opt: { shells?: number; dPh?: number; dPc?: number; N?: number } = {}): HxOut {
  const N = opt.N ?? 60, Ph = Math.max(1000, hot.P - (opt.dPh ?? 0)), Pc = Math.max(1000, cold.P - (opt.dPc ?? 0));
  const close = (Q: number): { h: StreamState; c: StreamState } => ({ h: th.streamPH(hot.n, hot.H - Q, Ph, hot.T), c: th.streamPH(cold.n, cold.H + Q, Pc, cold.T) });
  if (hot.m <= 0 || cold.m <= 0 || UA <= 0 || Math.abs(hot.T - cold.T) < 1e-9) {
    const { h, c } = close(0);
    return { Q: 0, hot: h, cold: c, x: [0, 1], Th: [hot.T, h.T], Tc: [cold.T, c.T], eps: 0, NTU: 0, Cr: 0, dTlm: 0 };
  }
  const fT = curve(th, hot, cold.T), gT = curve(th, cold, hot.T);
  const QmaxH = hot.H - th.streamTP(hot.n, cold.T, hot.P).H, QmaxC = th.streamTP(cold.n, hot.T, cold.P).H - cold.H;
  const Qmax = Math.abs(QmaxH) < Math.abs(QmaxC) ? QmaxH : QmaxC;
  const dT = hot.T - cold.T, Cmin = Qmax / dT, Cr = Math.min(Math.abs(QmaxH), Math.abs(QmaxC)) / Math.max(Math.abs(QmaxH), Math.abs(QmaxC)), NTU = UA / Cmin;
  let eff = UA, march: 'contre' | 'co' = 'contre';
  if (cfg === 'co') march = 'co';
  else if (cfg !== 'contre') eff = Cmin * counterNTU(Math.min(1 - 1e-12, effectiveness(cfg, NTU, Cr, opt.shells)), Cr);
  // Marche depuis l'entrée chaude ; q = chaleur cumulée. Pas implicite (point milieu) stable même à NUT élevé.
  const run = (Q: number, rec?: { x: number[]; Th: number[]; Tc: number[] }) => {
    let q = 0;
    const Tc = (z: number) => gT(march === 'contre' ? cold.H + Q - z : cold.H + z);
    const slope = (z: number) => fT(hot.H - z) - Tc(z);
    const dA = eff / N;
    rec?.x.push(0); rec?.Th.push(hot.T); rec?.Tc.push(Tc(0));
    for (let i = 0; i < N; i++) {
      const k1 = dA * slope(q), k2 = dA * slope(q + k1 / 2), k3 = dA * slope(q + k2 / 2), k4 = dA * slope(q + k3);
      q += (k1 + 2 * k2 + 2 * k3 + k4) / 6;
      rec?.x.push((i + 1) / N); rec?.Th.push(fT(hot.H - q)); rec?.Tc.push(Tc(q));
    }
    return q;
  };
  const Q = march === 'co' ? run(0) : findRoot((z) => run(z) - z, 0, Qmax * (1 - 1e-12), 1e-13);
  const rec = { x: [] as number[], Th: [] as number[], Tc: [] as number[] };
  run(Q, rec);
  const { h, c } = close(Q);
  return { Q, hot: h, cold: c, ...rec, eps: Q / Qmax, NTU, Cr, dTlm: UA > 0 ? Q / eff : 0 };
}

export interface SideGeom { Dh: number; area: number; heating: boolean }
export interface SideOut { h: number; Re: number; Pr: number; u: number; dPperM: number; regime: string }

/** Coefficient de film en conduite : Colburn (Nu = 0,023·Re^0,8·Pr^1/3) en turbulent, Nu = 3,66 en laminaire, interpolation entre les deux. */
export function pipeFilm(th: Thermo, s: StreamState, g: SideGeom): SideOut {
  const Q = s.QL + s.QV;
  if (Q <= 0) return { h: 0, Re: 0, Pr: 0, u: 0, dPperM: 0, regime: 'nul' };
  const gas = s.beta > 0.5, rho = s.m / Q, mu = gas ? th.muV(s.T) : th.muL(s.nL, s.T), lam = gas ? th.lambdaV(s.T) : th.lambdaL(s.n);
  const cp = th.cpFlow(s) / s.m, u = Q / g.area, Re = (rho * u * g.Dh) / mu, Pr = (cp * mu) / lam;
  const turb = 0.023 * Math.pow(Math.max(Re, 1), 0.8) * Math.cbrt(Pr);
  const w = Math.min(1, Math.max(0, (Re - 2300) / 7700)), Nu = Re < 2300 ? 3.66 : (1 - w) * 3.66 + w * turb;
  const f = Re < 2300 ? 64 / Math.max(Re, 1e-3) : 0.3164 / Math.pow(Re, 0.25);
  const two = s.beta > 0.01 && s.beta < 0.99;
  return { h: two ? 3000 : (Nu * lam) / g.Dh, Re, Pr, u, dPperM: (f * rho * u * u) / (2 * g.Dh), regime: two ? 'diphasique' : Re < 2300 ? 'laminaire' : Re < 1e4 ? 'transitoire' : 'turbulent' };
}
