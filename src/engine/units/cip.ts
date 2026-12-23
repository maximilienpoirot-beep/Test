/** Nettoyage en place : cinq étapes (eau, soude, eau, acide, eau) sur une ligne encrassée. */
import type { Params, StreamState } from '../schema';
import { integrate, sum } from '../numerics';
import { R } from '../thermo';
import { alert, M, N, numP, profile, result, scale, type DynamicModel, type Inlets, type UnitContext, type UnitModel } from './base';

export const CIP_STEPS = ['Prérinçage', 'Soude', 'Rinçage', 'Acide', 'Rinçage final'];
const TK = ['t1', 't2', 't3', 't4', 't5'], TD = [300, 1200, 300, 900, 600], SRC = ['eau', 'soude', 'eau', 'acide', 'eau'] as const;
const times = (p: Params) => TK.map((k, i) => Math.max(1, numP(p, k, TD[i])));
const total = (p: Params) => sum(times(p));
const stepAt = (t: number, p: Params) => { const d = times(p); let a = 0; for (let i = 0; i < 5; i++) { a += d[i]; if (t < a) return i; } return 5; };
/** Courant réellement envoyé dans la ligne à l'étape i, chauffé : le lot moyen est délivré pendant ses seules étapes */
function sent(i: number, inp: Inlets, p: Params, ctx: UnitContext): { s: StreamState; Q: number } {
  if (i > 4) return { s: ctx.th.empty(), Q: 0 };
  const d = times(p), src = SRC[i], use = sum(d.filter((_, j) => SRC[j] === src)), raw = scale(inp[src], total(p) / use);
  if (raw.m <= 0) return { s: raw, Q: 0 };
  const T = src === 'soude' ? numP(p, 'Ts', 348.15) : src === 'acide' ? numP(p, 'Ta', 333.15) : raw.T, s = ctx.th.streamTP(raw.n, Math.max(T, raw.T), raw.P, 'L');
  return { s, Q: s.H - raw.H };
}
const area = (p: Params) => (Math.PI * numP(p, 'D', 0.05) ** 2) / 4;
const mass = (s: StreamState, id: string, ctx: UnitContext) => (id in ctx.th.idx && s.QL > 0 ? (s.n[ctx.th.idx[id]] * ctx.th.comps[ctx.th.idx[id]].M) / s.QL : 0);
/** y = [soude, acide en sortie de ligne (kg/m³), dépôt organique, dépôt minéral (0..1)] */
function rhs(t: number, y: number[], inp: Inlets, p: Params, ctx: UnitContext): number[] {
  const { s } = sent(stepAt(t, p), inp, p, ctx);
  if (s.m <= 0) return [0, 0, 0, 0];
  const V = area(p) * numP(p, 'L', 60), u = s.QL / area(p), k = s.QL / V, mech = (u / 1.5) ** 1.2, arr = (E: number, T0: number) => Math.exp((-E / R) * (1 / s.T - 1 / T0)), cs = y[0] / 20, ca = y[1] / 12;
  const kOrg = mech * (numP(p, 'kOrg', 0.005) * (cs / (0.3 + 0.7 * cs + 1e-9)) * arr(55000, 348.15) + 2e-4 * arr(20000, 298.15)), kMin = mech * (numP(p, 'kMin', 0.006) * (ca / (0.3 + 0.7 * ca + 1e-9)) * arr(40000, 333.15) + 2e-5);
  return [k * (mass(s, 'soude', ctx) - y[0]), k * (mass(s, 'acide', ctx) - y[1]), -kOrg * y[2], -kMin * y[3]];
}
const start = (p: Params) => [0, 0, numP(p, 'org', 0.7), numP(p, 'min', 0.3)];

const dynamic: DynamicModel = {
  applies: () => true, stiff: true, init: (_i, p) => start(p), atol: () => [1e-3, 1e-3, 1e-6, 1e-6], horizon: (_i, p) => total(p), deriv: rhs,
  output: (t, y, inp, p, ctx) => {
    const i = stepAt(t, p), { s, Q } = sent(i, inp, p, ctx), mi = inp.eau.m + inp.soude.m + inp.acide.m, Hi = inp.eau.H + inp.soude.H + inp.acide.H, dirt = y[2] + y[3], d = numP(p, 'org', 0.7) + numP(p, 'min', 0.3);
    const alerts = i > 4 && dirt > 0.02 * d ? [alert('attention', 'RESIDU', `Cycle terminé avec ${((100 * dirt) / d).toFixed(1)} % du dépôt initial.`)] : [alert('info', 'ETAPE', i > 4 ? 'Cycle terminé.' : `Étape ${i + 1} sur 5 : ${CIP_STEPS[i]}.`)];
    // Les bacs de solution absorbent l'écart entre débit moyen et débit de l'étape
    return result({ out: s.m > 0 ? s : ctx.th.empty() }, { Q, accM: mi - s.m, accH: Hi + Q - s.H, alerts, metrics: [M('org', 'Dépôt organique restant', y[2] / (numP(p, 'org', 0.7) || 1), 'fraction'), M('min', 'Dépôt minéral restant', y[3] / (numP(p, 'min', 0.3) || 1), 'fraction'), M('cs', 'Soude en sortie', y[0], 'masseVol'), M('ca', 'Acide en sortie', y[1], 'masseVol'), M('u', 'Vitesse dans la ligne', s.QL / area(p), 'vitesse')], visual: { T: [s.m > 0 ? s.T : 298.15], step: i, profile: [dirt / (d || 1)] } });
  },
};

export const cipLine: UnitModel = {
  type: 'cip_line', label: 'Ligne de nettoyage (NEP)', category: 'Boucles & Utilitaires', description: 'Séquence eau, soude, eau, acide, eau',
  ports: [{ id: 'eau', label: 'Eau', dir: 'in', required: true }, { id: 'soude', label: 'Soude', dir: 'in', required: true }, { id: 'acide', label: 'Acide', dir: 'in', required: true }, { id: 'out', label: 'Effluent', dir: 'out' }],
  params: [
    N('D', 'Diamètre de la ligne', 'petiteLongueur', 0.05, 0.005, 1), N('L', 'Longueur de la ligne', 'longueur', 60, 1, 5000), ...CIP_STEPS.map((l, i) => N(TK[i], `Durée ${i + 1} : ${l.toLowerCase()}`, 'duree', TD[i], 1, 1e5)), N('Ts', 'Température de la soude', 'temperature', 348.15, 280, 370), N('Ta', 'Température de l\'acide', 'temperature', 333.15, 280, 370),
    N('org', 'Dépôt organique initial', 'fraction', 0.7, 0, 1), N('min', 'Dépôt minéral initial', 'fraction', 0.3, 0, 1), N('kOrg', 'Vitesse de détachement par la soude (1/s)', 'none', 0.005, 0, 1), N('kMin', 'Vitesse de détachement par l\'acide (1/s)', 'none', 0.006, 0, 1),
  ],
  assumptions: [
    'Les débits du schéma sont des moyennes sur le cycle ; chaque solution est délivrée pendant ses seules étapes', 'Détachement du premier ordre, accéléré par la température (Arrhenius), la concentration (saturation) et la vitesse (puissance 1,2) : cercle de Sinner simplifié', 'Constantes de référence à 1,5 m/s : ordres de grandeur, à caler sur des essais', 'Ligne assimilée à une cuve agitée pour les transitions entre solutions ; masse du dépôt négligée dans le bilan ; pas de neutralisation soude-acide',
  ],
  solve: (inp, p, ctx) => {
    const { th } = ctx, T = total(p), d = times(p), n = th.zeros(), alerts = [];
    let Q = 0, H = 0;
    for (const k of ['eau', 'soude', 'acide'] as const) { inp[k].n.forEach((v, i) => { n[i] += v; }); H += inp[k].H; }
    const st = d.map((_, i) => sent(i, inp, p, ctx)); st.forEach((q, i) => { Q += (q.Q * d[i]) / T; });
    const out = th.streamPH(n, H + Q, inp.eau.m > 0 ? inp.eau.P : 101325, 310, 'L'), t: number[] = [], ys: number[][] = [];
    let y = start(p), t0 = 0;
    const rec = (tt: number, v: number[]) => { if (t.length && tt - t[t.length - 1] < T / 150 && tt < T) return; t.push(tt); ys.push(v); };
    rec(0, y);
    d.forEach((dt) => { y = integrate((tt, v) => rhs(Math.min(tt, t0 + dt * (1 - 1e-9)), v, inp, p, ctx), y, t0, t0 + dt, { rtol: 1e-5, atol: [1e-3, 1e-3, 1e-7, 1e-7], stiff: true, hMax: dt / 12, onStep: rec }).y; t0 += dt; });
    const o0 = numP(p, 'org', 0.7) || 1, m0 = numP(p, 'min', 0.3) || 1, res = (y[2] + y[3]) / (numP(p, 'org', 0.7) + numP(p, 'min', 0.3) || 1), u = Math.min(...st.map((q) => q.s.QL)) / area(p), Re = Math.min(...st.map((q) => (q.s.QL > 0 ? ((q.s.m / q.s.QL) * (q.s.QL / area(p)) * numP(p, 'D', 0.05)) / th.muL(q.s.n, q.s.T) : 0)));
    if (st.some((q) => q.s.m <= 0)) alerts.push(alert('attention', 'SOLUTION', 'Une des solutions n\'est pas alimentée : étape sans effet.'));
    if (res > 0.02) alerts.push(alert(res > 0.1 ? 'critique' : 'attention', 'RESIDU', `Il reste ${(100 * res).toFixed(1)} % du dépôt : allongez les étapes, chauffez ou accélérez.`));
    if (u < 1) alerts.push(alert('attention', 'VITESSE', `Vitesse minimale de ${u.toFixed(2)} m/s : au moins 1 à 1,5 m/s conseillés.`));
    if (y[0] + y[1] > 0.05) alerts.push(alert('attention', 'RINCAGE', 'Traces de produits chimiques en fin de cycle : prolongez le rinçage final.'));
    const ax: [string, 'duree', number[]] = ['Temps', 'duree', t];
    return result({ out }, {
      Q, alerts, metrics: [M('res', 'Dépôt restant', res, 'fraction'), M('ro', 'Organique restant', y[2] / o0, 'fraction'), M('rm', 'Minéral restant', y[3] / m0, 'fraction'), M('tt', 'Durée du cycle', T, 'duree'), M('u', 'Vitesse minimale', u, 'vitesse'), M('Re', 'Reynolds minimal', Re, 'none'), M('Vw', 'Volume total par cycle', sum(st.map((q, i) => q.s.QL * d[i])), 'volume'), M('Q', 'Chauffage moyen', Q, 'puissance')],
      profiles: [profile('dirt', 'Dépôt restant', ax, ['Part du dépôt initial', 'fraction'], [{ name: 'Organique', y: ys.map((v) => v[2] / o0) }, { name: 'Minéral', y: ys.map((v) => v[3] / m0) }]), profile('c', 'Produits en sortie de ligne', ax, ['Concentration', 'masseVol'], [{ name: 'Soude', y: ys.map((v) => v[0]) }, { name: 'Acide', y: ys.map((v) => v[1]) }])],
      visual: { T: [out.T], profile: [res] },
    });
  },
  dynamic,
};
