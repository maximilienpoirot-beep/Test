/** Dynamique de cuves agitées liquides en série : état [N_i (mol), T] par cuve. Sert au RPA, à la cascade et au piston liquide. */
import type { Params, StreamState, UnitResult } from '../schema';
import type { CompiledReaction } from '../kinetics';
import { integrate } from '../numerics';
import type { Thermo } from '../thermo';
import { activeReactions, alert, conversion, limitingReactant, M, numP, profile, result, strP, type DynamicModel, type UnitContext } from './base';

interface CellRate { dn: number[]; dT: number; out: StreamState; Q: number; Qr: number }

/** Bilan d'une cuve liquide à volume constant : le débit de sortie compense la variation de volume. */
function cell(th: Thermo, rx: CompiledReaction[], n: number[], T: number, inl: StreamState, V: number, UA: number, Tc: number, P: number, wCat: number): CellRate {
  const nc = th.n, C = new Array<number>(nc);
  let vol = 0, qin = 0, cap = 0, tot = 0;
  for (let i = 0; i < nc; i++) { const v = th.comps[i].M / th.comps[i].rhoLiq, k = Math.max(0, n[i]); vol += k * v; qin += inl.n[i] * v; cap += k * th.cpL(i, T); tot += k; }
  for (let i = 0; i < nc; i++) C[i] = Math.max(0, n[i]) / (vol || 1);
  const gen = th.zeros();
  let Qr = 0, dv = 0;
  for (const r of rx) {
    if (r.spec.phase !== 'L') continue;
    const q = r.rate(C, T) * vol * (r.catalytic ? wCat : 1);
    Qr -= q * r.dHr;
    for (let i = 0; i < nc; i++) if (r.nu[i]) gen[i] += r.nu[i] * q;
  }
  for (let i = 0; i < nc; i++) dv += (gen[i] * th.comps[i].M) / th.comps[i].rhoLiq;
  // Rappel vers le volume nominal V avec la constante de temps du temps de passage
  const q = Math.max(0, qin + dv + (vol - V) * (qin / V)), nOut = C.map((c) => c * q), dn = th.zeros(), Q = UA * (Tc - T);
  let e = inl.H + Q + Qr;
  for (let i = 0; i < nc; i++) { dn[i] = inl.n[i] + gen[i] - nOut[i]; e -= (inl.n[i] + gen[i]) * th.hL(i, T); }
  return { dn, dT: tot > 0 ? e / cap : 0, out: th.streamTP(nOut, T, P, 'L'), Q, Qr };
}

export function tanksDynamic(count: (p: Params) => number, volume: (p: Params) => number, rpm: (p: Params) => number): DynamicModel {
  const eva = (y: number[], inl: StreamState, p: Params, ctx: UnitContext) => {
    const { th } = ctx, k = count(p), nv = th.n + 1, V = volume(p) / k, rx = activeReactions(p, ctx);
    const mode = strP(p, 'mode', 'refroidi'), P = numP(p, 'P', 0) || inl.P, UA = mode === 'refroidi' ? numP(p, 'UA', 0) / k : 0;
    const cells: (CellRate & { n: number[]; T: number })[] = [];
    let cur = inl;
    for (let j = 0; j < k; j++) {
      const n = y.slice(j * nv, j * nv + th.n), T = y[j * nv + th.n];
      const c = cell(th, rx, n, T, cur, V, UA, numP(p, 'Tc', 293.15), P, numP(p, 'wCat', 0));
      if (mode === 'isotherme') {
        // Régulation idéale : la puissance échangée annule dT/dt
        let cap = 0;
        for (let i = 0; i < th.n; i++) cap += Math.max(0, n[i]) * th.cpL(i, T);
        const want = (numP(p, 'Tset', 323.15) - T) / 30;
        c.Q = (want - c.dT) * cap; c.dT = want;
      }
      cells.push({ ...c, n, T });
      cur = c.out;
    }
    return cells;
  };
  return {
    applies: ({ in: s }, p) => strP(p, 'phase', 'auto') !== 'G' && s.QL > 0 && s.beta < 0.05,
    init: ({ in: s }, p, { th, rx }, ss, cold) => {
      const k = count(p), V = volume(p) / k, y: number[] = [];
      for (let j = 0; j < k; j++) {
        const o = !cold && ss ? ss.outlets.out : s;
        const base = o.QL > 0 && o.beta < 0.05 ? o : s;
        // Démarrage à froid : cuve pleine du liquide d'alimentation, à la température d'entrée
        const v = base.n.reduce((a, b, i) => a + (b * th.comps[i].M) / th.comps[i].rhoLiq, 0);
        y.push(...base.n.map((b) => (b / v) * V), base.T);
      }
      if (!cold && ss && k > 1 && ss.visual.T.length >= k) for (let j = 0; j < k; j++) y[j * (th.n + 1) + th.n] = ss.visual.T[Math.round((j * (ss.visual.T.length - 1)) / (k - 1))];
      // Plusieurs cuves : on laisse le profil s'établir à alimentation constante avant t = 0
      if (!cold && ss && k > 1) return integrate((_t, v) => eva(v, s, p, { th, rx }).flatMap((c) => [...c.dn, c.dT]), y, 0, (6 * V * k) / (s.QL || 1), { rtol: 1e-6, atol: 1e-3 }).y;
      return y;
    },
    deriv: (_t, y, { in: s }, p, ctx) => eva(y, s, p, ctx).flatMap((c) => [...c.dn, c.dT]),
    atol: (y, p, { th }) => { const nv = th.n + 1, k = count(p); let tot = 0; for (let i = 0; i < th.n; i++) tot += y[i]; return Array.from({ length: k * nv }, (_, i) => (i % nv === th.n ? 1e-3 : 1e-7 * tot)); },
    inject: (y, i, n) => { const z = y.slice(); z[i] += n; return z; },
    horizon: ({ in: s }, p) => (5 * volume(p)) / (s.QL || 1),
    output: (_t, y, { in: s }, p, ctx): UnitResult => {
      const { th } = ctx, cs = eva(y, s, p, ctx), out = cs[cs.length - 1].out, lim = limitingReactant(s.n, activeReactions(p, ctx));
      const Q = cs.reduce((a, c) => a + c.Q, 0), Qr = cs.reduce((a, c) => a + c.Qr, 0), T = cs.map((c) => c.T), Tmax = numP(p, 'Tmax', 473.15), hot = Math.max(...T);
      let accM = 0, accH = 0;
      for (const c of cs) for (let i = 0; i < th.n; i++) { accM += c.dn[i] * th.comps[i].M; accH += c.dn[i] * th.hL(i, c.T) + Math.max(0, c.n[i]) * th.cpL(i, c.T) * c.dT; }
      const alerts = [];
      if (hot > Tmax) alerts.push(alert('critique', 'EMBALLEMENT', `Température de ${(hot - 273.15).toFixed(0)} °C, au-dessus de la limite de sécurité : emballement thermique.`));
      else if (Math.max(...cs.map((c) => c.dT)) > 0.5) alerts.push(alert('attention', 'MONTEE', 'Montée en température rapide (plus de 0,5 K/s).'));
      const P = numP(p, 'P', 0) || s.P, Pb = th.bubbleP(out.n, out.T);
      if (Pb > P) alerts.push(alert('attention', 'EBULLITION', `Pression de bulle (${(Pb / 1e5).toFixed(1)} bar) supérieure à la pression : ébullition non modélisée ici.`));
      const x = cs.map((_, i) => i + 1);
      return result({ out }, {
        Q, Qr, accM, accH, alerts,
        metrics: [
          ...(lim >= 0 ? [M('X', `Conversion instantanée (${th.comps[lim].name})`, conversion(s, out, lim), 'fraction')] : []),
          M('T', 'Température de sortie', out.T, 'temperature'), M('Qr', 'Chaleur dégagée par la réaction', Qr, 'puissance'), M('Q', 'Chaleur reçue', Q, 'puissance'),
          M('tau', 'Temps de passage', volume(p) / (s.QL || 1), 'temps'),
        ],
        profiles: cs.length > 1 ? [profile('T', 'Température par compartiment', ['Compartiment', 'none', x], ['Température', 'temperature'], [{ name: 'T', y: T }])] : [],
        visual: { T, level: 0.8, gas: 0, rpm: rpm(p) },
      });
    },
  };
}
