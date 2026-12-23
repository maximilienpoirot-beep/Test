/** Thermodynamique : équilibres V-L, enthalpies, flash TP et PH. Modèle enfichable via ActivityModel. */
import type { ComponentSpec, StreamState, ThermoPackageId } from './schema';
import { findRoot } from './numerics';

export const R = 8.314462618;
export const TREF = 298.15;
export const PATM = 101325;
const TCP_MAX = 1500;

/** Point d'extension : un modèle non idéal (Wilson, NRTL) fournit γ_i(x, T) ; un futur LLE s'appuiera dessus. */
export interface ActivityModel { id: ThermoPackageId; label: string; gamma: ((x: number[], T: number) => number[]) | null }
export const ACTIVITY_MODELS: Record<ThermoPackageId, ActivityModel> = {
  ideal: { id: 'ideal', label: 'Gaz parfait, loi de Raoult et constantes de Henry', gamma: null },
};

export type ForcePhase = 'L' | 'G' | undefined;
interface FlashOut { beta: number; nL: number[]; nV: number[]; bubble: number }

const polyInt = (c: readonly number[], T: number) => T * (c[0] + T * (c[1] / 2 + T * (c[2] / 3 + (T * c[3]) / 4)));
const poly = (c: readonly number[], T: number) => c[0] + T * (c[1] + T * (c[2] + T * c[3]));
const cpAt = (c: readonly number[], T: number) => poly(c, Math.min(T, TCP_MAX));
/** ∫Cp dT de T0 à T, avec Cp figé au-delà de 1500 K (hors validité des polynômes). */
const dh = (c: readonly number[], T0: number, T: number) =>
  T <= TCP_MAX ? polyInt(c, T) - polyInt(c, T0) : polyInt(c, TCP_MAX) - polyInt(c, T0) + poly(c, TCP_MAX) * (T - TCP_MAX);

/** Rachford-Rice : fraction vapeur telle que Σ z(K-1)/(1+β(K-1)) = 0. Suppose un état diphasique. */
export function rachfordRice(z: number[], K: number[]): number {
  let lo = 0, hi = 1, b = 0.5;
  for (let it = 0; it < 100; it++) {
    let f = 0, d = 0;
    for (let i = 0; i < z.length; i++) {
      if (z[i] <= 0) continue;
      const k = K[i] - 1, q = k / (1 + b * k);
      f += z[i] * q; d -= z[i] * q * q;
    }
    if (f > 0) lo = b; else hi = b;
    let nb = b - f / d;
    if (!(nb > lo && nb < hi)) nb = 0.5 * (lo + hi);
    if (Math.abs(nb - b) < 1e-14) return nb;
    b = nb;
  }
  return b;
}

export class Thermo {
  readonly n: number;
  readonly ids: string[];
  readonly idx: Record<string, number> = {};
  readonly model: ActivityModel;

  constructor(readonly comps: ComponentSpec[], pkg: ThermoPackageId = 'ideal') {
    this.n = comps.length;
    this.ids = comps.map((c) => c.id);
    comps.forEach((c, i) => { this.idx[c.id] = i; });
    this.model = ACTIVITY_MODELS[pkg];
  }

  zeros(): number[] { return new Array<number>(this.n).fill(0); }

  /** Pression de vapeur saturante (Antoine), Pa ; 0 pour un composé non volatil */
  psat(i: number, T: number): number {
    const a = this.comps[i].antoine;
    if (this.comps[i].kind !== 'condensable' || !a) return 0;
    const d = T + a.C;
    return d <= 5 ? 0 : Math.pow(10, a.A - a.B / d);
  }
  henry(i: number, T: number): number {
    const h = this.comps[i].henry;
    return h ? h.H298 * Math.exp((h.dHsol / R) * (1 / T - 1 / TREF)) : 1e10;
  }
  /** Volatilité K = y/x */
  K(T: number, P: number, x?: number[]): number[] {
    const g = this.model.gamma && x ? this.model.gamma(x, T) : null;
    const out = new Array<number>(this.n);
    for (let i = 0; i < this.n; i++) {
      const k = this.comps[i].kind;
      out[i] = k === 'condensable' ? ((g ? g[i] : 1) * this.psat(i, T)) / P : k === 'gaz' ? this.henry(i, T) / P : 0;
    }
    return out;
  }

  /* --- Enthalpies molaires (J/mol), référence 298,15 K --- */
  hL(i: number, T: number): number {
    const c = this.comps[i];
    return c.kind === 'gaz' ? dh(c.cpGas, TREF, T) + (c.henry?.dHsol ?? 0) : dh(c.cpLiq, TREF, T);
  }
  hV(i: number, T: number): number {
    const c = this.comps[i];
    if (c.kind === 'gaz') return dh(c.cpGas, TREF, T);
    if (c.kind !== 'condensable') return dh(c.cpLiq, TREF, T);
    return dh(c.cpLiq, TREF, c.Tb) + c.dHvap + dh(c.cpGas, c.Tb, T);
  }
  dHvap(i: number, T: number): number { return this.hV(i, T) - this.hL(i, T); }
  cpL(i: number, T: number): number { const c = this.comps[i]; return cpAt(c.kind === 'gaz' ? c.cpGas : c.cpLiq, T); }
  cpV(i: number, T: number): number { const c = this.comps[i]; return cpAt(c.kind === 'condensable' || c.kind === 'gaz' ? c.cpGas : c.cpLiq, T); }
  HL(n: number[], T: number): number { let h = 0; for (let i = 0; i < this.n; i++) if (n[i]) h += n[i] * this.hL(i, T); return h; }
  HV(n: number[], T: number): number { let h = 0; for (let i = 0; i < this.n; i++) if (n[i]) h += n[i] * this.hV(i, T); return h; }

  /* --- Équilibre --- */
  flash(n: number[], T: number, P: number, force?: ForcePhase): FlashOut {
    let F = 0;
    for (let i = 0; i < this.n; i++) F += n[i];
    const zero = this.zeros();
    if (F <= 0) return { beta: 0, nL: zero, nV: zero.slice(), bubble: 0 };
    if (force === 'L') return { beta: 0, nL: n.slice(), nV: zero, bubble: 0 };
    if (force === 'G') return { beta: 1, nL: zero, nV: n.slice(), bubble: 0 };
    const z = n.map((v) => v / F);
    let K = this.K(T, P, z);
    let beta = 0, bub = 0;
    for (let pass = 0; pass < (this.model.gamma ? 50 : 1); pass++) {
      bub = 0; let dew = 0;
      for (let i = 0; i < this.n; i++) {
        if (z[i] <= 0) continue;
        bub += z[i] * K[i];
        dew += K[i] > 0 ? z[i] / K[i] : Infinity;
      }
      beta = bub <= 1 ? 0 : dew <= 1 ? 1 : rachfordRice(z, K);
      if (!this.model.gamma) break;
      const x = z.map((v, i) => v / (1 + beta * (K[i] - 1)));
      const K2 = this.K(T, P, x);
      const d = Math.max(...K2.map((k, i) => Math.abs(k - K[i]) / (k + 1e-30)));
      K = K2;
      if (d < 1e-10) break;
    }
    if (beta <= 0) return { beta: 0, nL: n.slice(), nV: zero, bubble: bub };
    if (beta >= 1) return { beta: 1, nL: zero, nV: n.slice(), bubble: bub };
    const nL = new Array<number>(this.n), nV = new Array<number>(this.n);
    for (let i = 0; i < this.n; i++) {
      nV[i] = (n[i] * beta * K[i]) / (1 + beta * (K[i] - 1));
      nL[i] = n[i] - nV[i];
    }
    return { beta, nL, nV, bubble: bub };
  }

  /** Construit un courant à partir d'une répartition de phases donnée. */
  build(T: number, P: number, n: number[], nL: number[], nV: number[], H?: number): StreamState {
    let m = 0, QL = 0, tot = 0, V = 0;
    for (let i = 0; i < this.n; i++) {
      const c = this.comps[i];
      m += n[i] * c.M; tot += n[i]; V += nV[i];
      QL += (nL[i] * c.M) / c.rhoLiq;
    }
    return { T, P, n: n.slice(), nL, nV, beta: tot > 0 ? V / tot : 0, H: H ?? this.HL(nL, T) + this.HV(nV, T), m, QL, QV: (V * R * T) / P };
  }

  streamTP(n: number[], T: number, P: number, force?: ForcePhase): StreamState {
    const f = this.flash(n, T, P, force);
    return this.build(T, P, n, f.nL, f.nV);
  }

  /** Flash PH : trouve T telle que H(T) = H. L'enthalpie imposée est conservée exactement. */
  streamPH(n: number[], H: number, P: number, Tguess = 320, force?: ForcePhase): StreamState {
    let F = 0;
    for (let i = 0; i < this.n; i++) F += n[i];
    if (F <= 0) return this.empty(P);
    const at = (T: number) => { const f = this.flash(n, T, P, force); return { f, h: this.HL(f.nL, T) + this.HV(f.nV, T) - H }; };
    const tol = 1e-11 * (Math.abs(H) + F * 100);
    let lo = 0, hi = 0, T = Math.min(3900, Math.max(151, Tguess)), a = at(T);
    if (Math.abs(a.h) < tol) return this.build(T, P, n, a.f.nL, a.f.nV, H);
    // Encadrement autour de l'estimation
    let step = 5, b = a, other = T;
    const dir = a.h > 0 ? -1 : 1;
    for (let k = 0; k < 40; k++) {
      other = Math.min(4000, Math.max(150, T + dir * step));
      b = at(other);
      if (b.h * a.h <= 0 || other <= 150 || other >= 4000) break;
      T = other; a = b; step *= 2.5;
    }
    if (b.h * a.h > 0) return this.build(other, P, n, b.f.nL, b.f.nV, H);
    let l = dir > 0 ? a : b, u = dir > 0 ? b : a;
    lo = dir > 0 ? T : other; hi = dir > 0 ? other : T;
    let wl = l.h, wu = u.h, side = 0;
    for (let k = 0; k < 200 && hi - lo > 1e-9; k++) {
      let x = k % 3 === 2 ? 0.5 * (lo + hi) : (lo * wu - hi * wl) / (wu - wl);
      if (!(x > lo && x < hi)) x = 0.5 * (lo + hi);
      const c = at(x);
      if (Math.abs(c.h) < tol) return this.build(x, P, n, c.f.nL, c.f.nV, H);
      if (c.h > 0) { hi = x; u = c; wu = c.h; if (side === 1) wl /= 2; side = 1; }
      else { lo = x; l = c; wl = c.h; if (side === -1) wu /= 2; side = -1; }
    }
    // Saut d'enthalpie à T constante (corps pur) : mélange des deux états encadrants
    const w = u.h - l.h > 0 ? -l.h / (u.h - l.h) : 0;
    const nV = n.map((_, i) => (1 - w) * l.f.nV[i] + w * u.f.nV[i]);
    return this.build(0.5 * (lo + hi), P, n, n.map((v, i) => v - nV[i]), nV, H);
  }

  empty(P = PATM): StreamState {
    return { T: TREF, P, n: this.zeros(), nL: this.zeros(), nV: this.zeros(), beta: 0, H: 0, m: 0, QL: 0, QV: 0 };
  }

  /** Température de bulle à P (K) ; plafonnée à 1500 K si le mélange n'est pas volatil. */
  bubbleT(x: number[], P: number): number {
    let s = 0;
    for (let i = 0; i < this.n; i++) s += x[i];
    if (s <= 0) return TREF;
    const f = (T: number) => { const K = this.K(T, P, x); let b = 0; for (let i = 0; i < this.n; i++) b += (x[i] / s) * K[i]; return Math.log(b + 1e-300); };
    return f(150) > 0 ? 150 : f(1500) < 0 ? 1500 : findRoot(f, 150, 1500, 1e-12);
  }
  dewT(y: number[], P: number): number {
    let s = 0;
    for (let i = 0; i < this.n; i++) s += y[i];
    const f = (T: number) => { const K = this.K(T, P, y); let d = 0; for (let i = 0; i < this.n; i++) if (y[i] > 0) d += y[i] / s / Math.max(K[i], 1e-60); return -Math.log(d); };
    return f(150) > 0 ? 150 : f(1500) < 0 ? 1500 : findRoot(f, 150, 1500, 1e-12);
  }
  /** Pression de bulle à T (Pa) */
  bubbleP(x: number[], T: number): number {
    const K = this.K(T, 1, x);
    let s = 0, b = 0;
    for (let i = 0; i < this.n; i++) { s += x[i]; b += x[i] * K[i]; }
    return s > 0 ? b / s : 0;
  }

  /* --- Propriétés de transport --- */
  molarMass(n: number[]): number { let m = 0, s = 0; for (let i = 0; i < this.n; i++) { m += n[i] * this.comps[i].M; s += n[i]; } return s > 0 ? m / s : 0.018; }
  rhoL(n: number[]): number { let m = 0, v = 0; for (let i = 0; i < this.n; i++) { const k = n[i] * this.comps[i].M; m += k; v += k / this.comps[i].rhoLiq; } return v > 0 ? m / v : 1000; }
  rhoV(n: number[], T: number, P: number): number { return (P * this.molarMass(n)) / (R * T); }
  /** Viscosité liquide : mélange logarithmique massique, dépendance en T de type Andrade (E = 15 kJ/mol) */
  muL(n: number[], T: number): number {
    let m = 0, s = 0;
    for (let i = 0; i < this.n; i++) { if (n[i] <= 0 || this.comps[i].kind === 'gaz') continue; const k = n[i] * this.comps[i].M; m += k; s += k * Math.log(this.comps[i].muLiq); }
    return m > 0 ? Math.exp(s / m) * Math.exp((15000 / R) * (1 / Math.max(T, 200) - 1 / TREF)) : 1e-3;
  }
  /** Viscosité gaz : loi en T^0,7 calée sur l'air */
  muV(T: number): number { return 1.85e-5 * Math.pow(T / 300, 0.7); }
  lambdaL(n: number[]): number { let m = 0, s = 0; for (let i = 0; i < this.n; i++) { const k = n[i] * this.comps[i].M; m += k; s += k * this.comps[i].lambdaLiq; } return m > 0 ? s / m : 0.6; }
  lambdaV(T: number): number { return 0.026 * Math.pow(T / 300, 0.8); }
  /** Capacité thermique du courant (W/K) à phases figées */
  cpFlow(s: StreamState): number { let c = 0; for (let i = 0; i < this.n; i++) c += s.nL[i] * this.cpL(i, s.T) + s.nV[i] * this.cpV(i, s.T); return c; }
}
