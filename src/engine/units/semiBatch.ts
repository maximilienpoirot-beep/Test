/** Réacteur semi-continu : charge initiale puis dosage. En régime permanent, moyenne sur un cycle de la marche intégrée. */
import type { Params, StreamState } from '../schema';
import { integrate, sum } from '../numerics';
import { activeReactions, alert, limitingReactant, M, N, numP, profile, result, RX, S, strP, when, type DynamicModel, type Inlets, type UnitContext, type UnitModel } from './base';

interface Batch { n0: number[]; H0: number; T0: number; dn: number[]; dH: number; Tdose: number; tDose: number; tCyc: number }
/** Les débits du schéma sont des moyennes de cycle : quantité par lot = débit × durée du cycle. */
function recipe({ charge, dose }: Inlets, p: Params): Batch {
  const tDose = Math.max(1, numP(p, 'tDose', 14400)), tCyc = tDose + Math.max(0, numP(p, 'tHold', 7200));
  // Sans pied de cuve, le début du dosage (2 %) amorce le lot
  const heel = charge.m > 0 ? 0 : 0.02, n0 = charge.n.map((v, i) => (v + heel * dose.n[i]) * tCyc), H0 = (charge.H + heel * dose.H) * tCyc;
  return { n0, H0, T0: charge.m > 0 ? charge.T : dose.T, dn: dose.n.map((v) => ((1 - heel) * v * tCyc) / tDose), dH: ((1 - heel) * dose.H * tCyc) / tDose, Tdose: dose.T, tDose, tCyc };
}
interface Rates { dN: number[]; dT: number; Q: number; Qr: number; vol: number }
function balance(t: number, N_: number[], T: number, b: Batch, p: Params, ctx: UnitContext): Rates {
  const { th } = ctx, rx = activeReactions(p, ctx), nc = th.n, on = t < b.tDose, mode = strP(p, 'mode', 'refroidi'), fail = numP(p, 'tFail', 0);
  let vol = 0, cap = 0;
  for (let i = 0; i < nc; i++) { const k = Math.max(0, N_[i]); vol += (k * th.comps[i].M) / th.comps[i].rhoLiq; cap += k * th.cpL(i, T); }
  const C = N_.map((v) => Math.max(0, v) / (vol || 1)), dN = on ? b.dn.slice() : th.zeros();
  let Qr = 0;
  for (const r of rx) { if (r.spec.phase !== 'L') continue; const q = r.rate(C, T) * vol * (r.catalytic ? numP(p, 'wCat', 0) : 1); Qr -= q * r.dHr; for (let i = 0; i < nc; i++) dN[i] += r.nu[i] * q; }
  let e = Qr + (on ? b.dH : 0);
  for (let i = 0; i < nc; i++) if (dN[i]) e -= dN[i] * th.hL(i, T);
  let Q = 0;
  if (mode === 'isotherme') Q = ((numP(p, 'Tset', 353.15) - T) / 60) * cap - e;
  // Surface mouillée proportionnelle au remplissage ; panne éventuelle du refroidissement
  else if (mode === 'refroidi' && !(fail > 0 && t >= fail)) Q = numP(p, 'UA', 0) * Math.min(1, vol / numP(p, 'V', 5)) * (numP(p, 'Tc', 293.15) - T);
  return { dN, dT: cap > 0 ? (e + Q) / cap : 0, Q, Qr, vol };
}
/** Température qu'atteindrait le lot si le refroidissement cessait et si tout le réactif accumulé réagissait (MTSR). */
function mtsr(N_: number[], T: number, p: Params, ctx: UnitContext, lim: number): number {
  if (lim < 0) return T;
  const rx = activeReactions(p, ctx).filter((r) => r.nu[lim] < 0), cap = sum(N_.map((v, i) => Math.max(0, v) * ctx.th.cpL(i, T)));
  return rx.length && cap > 0 ? T + (Math.max(0, N_[lim]) * Math.max(0, ...rx.map((r) => r.dHr / r.nu[lim]))) / cap : T;
}
const limOf = (inp: Inlets, p: Params, ctx: UnitContext) => limitingReactant(ctx.th.zeros().map((_, i) => inp.charge.n[i] + inp.dose.n[i]), activeReactions(p, ctx));
const liquid = (n: number[], T: number, P: number, H: number | null, ctx: UnitContext): StreamState => { const c = n.map((v) => Math.max(0, v)); return H === null ? ctx.th.streamTP(c, T, P, 'L') : ctx.th.streamPH(c, H, P, T, 'L'); };

const dynamic: DynamicModel = {
  applies: () => true, stiff: true,
  init: (inp, p) => { const b = recipe(inp, p); return [...b.n0, b.T0]; },
  atol: (y) => { const s = sum(y.slice(0, -1).map(Math.abs)); return [...y.slice(0, -1).map(() => 1e-6 * s), 1e-3]; },
  horizon: (_i, p) => numP(p, 'tDose', 14400) + numP(p, 'tHold', 7200),
  deriv: (t, y, inp, p, ctx) => { const r = balance(t, y.slice(0, -1), y[y.length - 1], recipe(inp, p), p, ctx); return [...r.dN, r.dT]; },
  output: (t, y, inp, p, ctx) => {
    const { th } = ctx, b = recipe(inp, p), n = y.slice(0, -1), T = y[y.length - 1], r = balance(t, n, T, b, p, ctx), lim = limOf(inp, p, ctx), Tm = mtsr(n, T, p, ctx, lim), Tmax = numP(p, 'Tmax', 423.15);
    // Les bacs amont lissent les courants moyens : leur stock fait partie de l'accumulation
    const mIn = inp.charge.m + inp.dose.m, HIn = inp.charge.H + inp.dose.H, alerts = safety(T, Tm, Tmax);
    if (r.vol > numP(p, 'V', 5)) alerts.push(alert('critique', 'DEBORDEMENT', 'Le volume du lot dépasse celui du réacteur.'));
    if (numP(p, 'tFail', 0) > 0 && t >= numP(p, 'tFail', 0)) alerts.push(alert('attention', 'PANNE', 'Refroidissement en panne.'));
    const fed = lim >= 0 ? b.n0[lim] + b.dn[lim] * Math.min(t, b.tDose) : 0;
    return result({ out: th.empty(inp.dose.P) }, {
      Q: r.Q, Qr: r.Qr, accM: mIn, accH: HIn + r.Q + r.Qr, alerts,
      metrics: [M('T', 'Température du lot', T, 'temperature'), M('MTSR', 'Température après perte de refroidissement (MTSR)', Tm, 'temperature'), ...(lim >= 0 && fed > 0 ? [M('X', `Conversion du réactif dosé (${th.comps[lim].name})`, 1 - n[lim] / fed, 'fraction'), M('acc', 'Réactif accumulé', n[lim] * th.comps[lim].M, 'masse')] : []), M('Qr', 'Chaleur dégagée', r.Qr, 'puissance'), M('Q', 'Chaleur reçue', r.Q, 'puissance'), M('vol', 'Volume du lot', r.vol, 'volume')],
      visual: { T: [T], level: Math.min(1, r.vol / numP(p, 'V', 5)), rpm: numP(p, 'rpm', 1.5) },
    });
  },
};
function safety(T: number, Tm: number, Tmax: number) {
  if (T > Tmax) return [alert('critique', 'EMBALLEMENT', `Température de ${(T - 273.15).toFixed(0)} °C, au-dessus de la limite de ${(Tmax - 273.15).toFixed(0)} °C : emballement thermique.`)];
  return Tm > Tmax ? [alert('attention', 'ACCUMULATION_REACTIF', `Réactif accumulé : une perte de refroidissement mènerait à ${(Tm - 273.15).toFixed(0)} °C (MTSR), au-delà de la limite de sécurité.`)] : [];
}

export const semiBatch: UnitModel = {
  type: 'semi_batch', label: 'Réacteur semi-continu', category: 'Réaction', description: 'Cuve fermée avec charge initiale et dosage, risque d\'accumulation',
  ports: [{ id: 'charge', label: 'Charge initiale', dir: 'in' }, { id: 'dose', label: 'Dosage', dir: 'in', required: true }, { id: 'out', label: 'Lot moyen', dir: 'out' }],
  params: [
    N('V', 'Volume du réacteur', 'volume', 5, 1e-4, 1e3), N('tDose', 'Durée du dosage', 'temps', 14400, 1, 1e6), N('tHold', 'Durée de finition', 'temps', 7200, 0, 1e6),
    S('mode', 'Régime thermique', 'refroidi', [['refroidi', 'Double enveloppe'], ['adiabatique', 'Adiabatique'], ['isotherme', 'Isotherme']]),
    when(N('Tset', 'Température imposée', 'temperature', 353.15, 200, 700), (p) => p.mode === 'isotherme'), when(N('Tc', 'Température du fluide caloporteur', 'temperature', 343.15, 200, 700), (p) => p.mode === 'refroidi'), when(N('UA', 'UA cuve pleine', 'UA', 3000, 0, 1e7), (p) => p.mode === 'refroidi'),
    when(N('tFail', 'Panne de refroidissement à (0 = jamais)', 'temps', 0, 0, 1e6), (p) => p.mode === 'refroidi'), N('wCat', 'Charge en catalyseur', 'masseVol', 0, 0, 3000), N('rpm', 'Agitation (tr/s)', 'none', 1.5, 0, 50), N('Tmax', 'Température limite de sécurité', 'temperature', 423.15, 273.15, 1000), RX,
  ],
  assumptions: [
    'Les débits du schéma sont des moyennes : quantité par lot = débit × (dosage + finition). Le courant de sortie est le lot final ramené à la durée du cycle',
    'Lot liquide parfaitement agité, dosage à débit constant, volumes additifs, aucune évaporation (l\'ébullition ne limite pas la température)',
    'Surface d\'échange proportionnelle au remplissage ; UA indépendant de la viscosité, ce qui est optimiste en fin de polymérisation',
    'MTSR : température atteinte si tout le réactif accumulé réagit sans refroidissement (Stoessel)',
    'Polymérisation : quasi-stationnarité des radicaux, un seul coefficient empirique d\'effet de gel. Intégration semi-implicite ROS2',
    'En dynamique, des bacs amont absorbent l\'écart entre débit moyen et dosage réel ; la sortie est nulle pendant le lot',
  ],
  solve: (inp, p, ctx) => {
    const { th } = ctx, b = recipe(inp, p), lim = limOf(inp, p, ctx), Tmax = numP(p, 'Tmax', 423.15), nc = th.n, sc = Math.max(1e-9, sum(b.n0) + sum(b.dn) * b.tDose);
    const t: number[] = [], T: number[] = [], Tm: number[] = [], acc: number[] = [], X: number[] = [], q: number[] = [];
    let volMax = 0, next = 0;
    // y = [N_i, T, ∫Q, ∫Qr] : le bilan du cycle est fermé par l'enthalpie totale
    const f = (tt: number, y: number[]) => { const r = balance(tt, y.slice(0, nc), y[nc], b, p, ctx); return [...r.dN, r.dT, r.Q, r.Qr]; };
    const rec = (tt: number, y: number[]) => {
      if (tt < next && tt < b.tCyc) return;
      next = tt + b.tCyc / 160;
      const n = y.slice(0, nc), r = balance(tt, n, y[nc], b, p, ctx), fed = lim >= 0 ? b.n0[lim] + b.dn[lim] * Math.min(tt, b.tDose) : 1;
      t.push(tt); T.push(y[nc]); Tm.push(mtsr(n, y[nc], p, ctx, lim)); acc.push(lim >= 0 ? n[lim] * th.comps[lim].M : 0); X.push(lim >= 0 && fed > 0 ? 1 - n[lim] / fed : 0); q.push(r.Qr); volMax = Math.max(volMax, r.vol);
    };
    let y = [...b.n0, b.T0, 0, 0], ok = true;
    const atol = [...b.n0.map(() => 1e-8 * sc), 1e-3, 1e-7 * sc * 1e5, 1e-7 * sc * 1e5], fail = numP(p, 'tFail', 0), cuts = [0, ...[b.tDose, fail].filter((v) => v > 0 && v < b.tCyc).sort((u, v) => u - v), b.tCyc];
    rec(0, y);
    for (let i = 1; i < cuts.length; i++) if (cuts[i] > cuts[i - 1]) { const r = integrate(f, y, cuts[i - 1], cuts[i], { rtol: 1e-5, atol, stiff: true, hMax: b.tCyc / 60, h0: b.tCyc / 1e4, onStep: rec }); y = r.y; ok &&= r.ok; }
    // Conservation exacte des moles : les entrées sont connues, l'intégration ne porte que sur les avancements
    const nEnd = y.slice(0, nc).map((v) => Math.max(0, v)), mEnd = sum(nEnd.map((v, i) => v * th.comps[i].M)), fix = ((inp.charge.m + inp.dose.m) * b.tCyc) / (mEnd || 1);
    const Q = y[nc + 1] / b.tCyc, Qr = y[nc + 2] / b.tCyc, P = inp.dose.m > 0 ? inp.dose.P : inp.charge.P;
    const out = liquid(nEnd.map((v) => (v * fix) / b.tCyc), y[nc], P, inp.charge.H + inp.dose.H + Q + Qr, ctx);
    const hot = Math.max(...T), worst = Math.max(...Tm), alerts = safety(hot, worst, Tmax);
    if (!ok) alerts.push(alert('critique', 'RAIDE', 'Intégration du lot interrompue avant la fin du cycle.'));
    if (volMax > numP(p, 'V', 5)) alerts.push(alert('critique', 'DEBORDEMENT', `Le lot atteint ${volMax.toFixed(2)} m³, plus que le volume du réacteur.`));
    const ax = ['Temps', 'temps', t] as ['Temps', 'temps', number[]];
    return result({ out }, {
      Q, Qr, alerts,
      metrics: [
        ...(lim >= 0 ? [M('X', `Conversion finale (${th.comps[lim].name})`, X[X.length - 1], 'fraction')] : []), M('Thot', 'Température maximale du lot', hot, 'temperature'), M('MTSR', 'MTSR maximale', worst, 'temperature'), M('accMax', 'Accumulation maximale de réactif', Math.max(...acc), 'masse'),
        M('qMax', 'Pic de chaleur dégagée', Math.max(...q), 'puissance'), M('T', 'Température finale', y[nc], 'temperature'), M('vol', 'Volume final du lot', out.QL * b.tCyc, 'volume'), M('m', 'Masse par lot', out.m * b.tCyc, 'masse'),
      ],
      profiles: [
        profile('T', 'Température du lot', ax, ['Température', 'temperature'], [{ name: 'Lot', y: T }, { name: 'MTSR', y: Tm }]), ...(lim >= 0 ? [profile('acc', 'Réactif accumulé', ax, ['Masse', 'masse'], [{ name: th.comps[lim].name, y: acc }]), profile('X', 'Conversion du réactif introduit', ax, ['Conversion', 'fraction'], [{ name: th.comps[lim].name, y: X }])] : []),
        profile('q', 'Chaleur dégagée', ax, ['Puissance', 'puissance'], [{ name: 'Qr', y: q }]),
      ],
      visual: { T: [y[nc]], level: Math.min(1, (out.QL * b.tCyc) / numP(p, 'V', 5)), rpm: numP(p, 'rpm', 1.5) },
    });
  },
  dynamic,
};
