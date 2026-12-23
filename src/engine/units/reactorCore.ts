/** Noyau commun des réacteurs parfaitement agités : avancements isothermes puis bilan d'énergie. */
import type { DiagnosticAlert, StreamState } from '../schema';
import { ratesFromStream, type CompiledReaction } from '../kinetics';
import { findRoot, steadyState } from '../numerics';
import type { ForcePhase, Thermo } from '../thermo';
import { alert } from './base';

export interface CstrSpec {
  V: number;
  P: number;
  UA: number;
  Tc: number;
  mode: 'isotherme' | 'adiabatique' | 'refroidi';
  Tset: number;
  /** kg de catalyseur par m³ de réacteur */
  wCat: number;
  force: ForcePhase;
  /** Branche recherchée s'il existe plusieurs régimes permanents */
  branch: 'eteint' | 'allume';
  /** Fraction du volume accessible aux réactions homogènes */
  homog?: number;
}
export interface CstrOut { out: StreamState; xi: number[]; Q: number; Qr: number; roots: number[]; ok: boolean }

export const addExtents = (n0: number[], rx: CompiledReaction[], xi: number[]) => {
  const n = n0.slice();
  rx.forEach((r, j) => { for (let i = 0; i < n.length; i++) if (r.nu[i]) n[i] += r.nu[i] * xi[j]; });
  return n;
};
/** Écrête les résidus numériques négatifs */
export const cleanFlows = (n: number[]) => { let s = 0; for (const v of n) s += Math.abs(v); return n.map((v) => (v < 0 && v > -1e-9 * s ? 0 : v)); };

/** Avancements ξ_j (mol/s) d'un RPA isotherme : ξ_j = V·r_j(sortie) */
export function isothermalExtents(th: Thermo, rx: CompiledReaction[], n0: number[], T: number, s: Pick<CstrSpec, 'V' | 'P' | 'wCat' | 'force' | 'homog'>): { xi: number[]; ok: boolean } {
  if (!rx.length) return { xi: [], ok: true };
  const rates = (n: number[]) => ratesFromStream(rx, th.streamTP(n.map((v) => Math.max(0, v)), T, s.P, s.force), s.wCat, s.homog ?? 1).map((r) => r * s.V);
  if (rx.length === 1) {
    let lo = -Infinity, hi = Infinity;
    rx[0].nu.forEach((v, i) => { if (v < 0) hi = Math.min(hi, n0[i] / -v); if (v > 0) lo = Math.max(lo, -n0[i] / v); });
    if (!Number.isFinite(hi) || hi - lo <= 0) return { xi: [0], ok: true };
    if (!rx[0].spec.kinetics.type.startsWith('puissance') || !('reversible' in rx[0].spec.kinetics && rx[0].spec.kinetics.reversible)) lo = 0;
    const g = (x: number) => rates(addExtents(n0, rx, [x]))[0] - x;
    // Conversion quasi totale ou nulle : findRoot renvoie la borne
    return { xi: [hi <= 0 ? 0 : findRoot(g, lo, hi, 1e-13)], ok: true };
  }
  // Plusieurs réactions : continuation pseudo-transitoire sur les débits (n >= 0 garanti)
  const F = Math.max(1e-30, n0.reduce((a, b) => a + b, 0));
  const act = n0.map((_, i) => i).filter((i) => rx.some((r) => r.nu[i] !== 0));
  const full = (y: number[]) => { const n = n0.slice(); act.forEach((i, k) => { n[i] = y[k]; }); return n; };
  const f = (y: number[]) => {
    const r = rates(full(y));
    return act.map((i, k) => { let d = n0[i] - y[k]; rx.forEach((q, j) => { d += q.nu[i] * r[j]; }); return d; });
  };
  const sol = steadyState(f, act.map((i) => n0[i]), act.map(() => F), 1e-3);
  return { xi: rates(full(sol.y)), ok: sol.ok };
}

export function solveCstr(th: Thermo, rx: CompiledReaction[], inlet: StreamState, s: CstrSpec): CstrOut {
  const n0 = inlet.n;
  const heat = (xi: number[]) => rx.reduce((q, r, j) => q - xi[j] * r.dHr, 0);
  const finish = (T: number, xi: number[], ok: boolean, roots: number[]): CstrOut => {
    const n = cleanFlows(addExtents(n0, rx, xi)), Qr = heat(xi);
    if (s.mode === 'isotherme') {
      const out = th.streamTP(n, T, s.P, s.force);
      return { out, xi, Q: out.H - inlet.H - Qr, Qr, roots, ok };
    }
    const Q = s.mode === 'adiabatique' ? 0 : s.UA * (s.Tc - T);
    return { out: th.streamPH(n, inlet.H + Q + Qr, s.P, T, s.force), xi, Q, Qr, roots, ok };
  };
  if (s.mode === 'isotherme') { const e = isothermalExtents(th, rx, n0, s.Tset, s); return finish(s.Tset, e.xi, e.ok, [s.Tset]); }

  const UA = s.mode === 'adiabatique' ? 0 : s.UA;
  // Bilan d'énergie résiduel : chaleur évacuée - chaleur produite
  const phi = (T: number) => {
    const { xi } = isothermalExtents(th, rx, n0, T, s);
    return th.streamTP(cleanFlows(addExtents(n0, rx, xi)), T, s.P, s.force).H - inlet.H - UA * (s.Tc - T) - heat(xi);
  };
  const lo = Math.min(inlet.T, UA > 0 ? s.Tc : inlet.T) - 80;
  const roots: number[] = [];
  let Tp = Math.max(160, lo), fp = phi(Tp);
  for (let T = Tp; T < 1600 && roots.length < 5;) {
    T += T < 700 ? 7 : 30;
    const f = phi(T);
    if (fp * f <= 0) roots.push(findRoot(phi, Tp, T, 1e-12));
    Tp = T; fp = f;
    // Plus aucune intersection possible quand l'évacuation domine très largement
    if (roots.length && T > 900) break;
  }
  if (!roots.length) return finish(inlet.T, rx.map(() => 0), false, []);
  const T = s.branch === 'allume' ? roots[roots.length - 1] : roots[0];
  const e = isothermalExtents(th, rx, n0, T, s);
  return finish(T, e.xi, e.ok, roots);
}

export function reactorAlerts(th: Thermo, r: CstrOut, s: Pick<CstrSpec, 'P' | 'force' | 'mode'>, Tin: number, Tmax: number): DiagnosticAlert[] {
  const out: DiagnosticAlert[] = [];
  if (!r.ok) out.push(alert('critique', 'RPA_NC', 'Le bilan du réacteur n\'a pas convergé.'));
  if (r.roots.length > 1) out.push(alert('attention', 'MULTIPLICITE', `${r.roots.length} régimes permanents possibles : ${r.roots.map((T) => `${(T - 273.15).toFixed(0)} °C`).join(', ')}. Une perturbation peut faire basculer le réacteur.`));
  if (r.out.T > Tmax) out.push(alert('critique', 'EMBALLEMENT', `Température de ${(r.out.T - 273.15).toFixed(0)} °C, au-dessus de la limite de ${(Tmax - 273.15).toFixed(0)} °C : emballement thermique.`));
  if (s.force === 'L') {
    const Pb = th.bubbleP(r.out.n, r.out.T);
    if (Pb > s.P) out.push(alert('attention', 'EBULLITION', `Pression de bulle de ${(Pb / 1e5).toFixed(1)} bar, supérieure à la pression du réacteur : le liquide bouillirait. Augmentez la pression ou le refroidissement.`));
  }
  if (s.mode !== 'isotherme' && r.out.T - Tin > 150 && r.out.T <= Tmax) out.push(alert('attention', 'EXOTHERMIE', `Élévation de température de ${(r.out.T - Tin).toFixed(0)} K dans le réacteur.`));
  return out;
}
