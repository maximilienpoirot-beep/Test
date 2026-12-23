/** RPA et cascade de N RPA, en régime permanent et dynamique. */
import type { Params, StreamState, UnitResult } from '../schema';
import type { ForcePhase } from '../thermo';
import { activeReactions, alert, conversion, limitingReactant, M, N, numP, PIN, POUT, profile, result, RX, S, strP, when, type UnitContext, type UnitModel } from './base';
import { reactorAlerts, solveCstr, type CstrOut, type CstrSpec } from './reactorCore';
import { tanksDynamic } from './tanks';

export const thermalParams = [
  S('mode', 'Régime thermique', 'refroidi', [['refroidi', 'Double enveloppe'], ['adiabatique', 'Adiabatique'], ['isotherme', 'Isotherme']]),
  when(N('Tset', 'Température imposée', 'temperature', 323.15, 150, 2000), (p) => p.mode === 'isotherme'),
  when(N('Tc', 'Température du fluide caloporteur', 'temperature', 293.15, 150, 1500), (p) => p.mode === 'refroidi'),
  when(N('UA', 'UA double enveloppe', 'UA', 5000, 0, 1e8), (p) => p.mode === 'refroidi'),
];
export const phaseParam = S('phase', 'Phase dans le réacteur', 'auto', [['auto', 'Équilibre V-L'], ['L', 'Liquide sous pression'], ['G', 'Gaz']]);
export const asForce = (v: string): ForcePhase => (v === 'L' || v === 'G' ? v : undefined);

export function cstrSpec(p: Params, inlet: StreamState, V: number, UA: number): CstrSpec {
  const mode = strP(p, 'mode', 'refroidi');
  return {
    V, UA, P: numP(p, 'P', 0) || inlet.P, Tc: numP(p, 'Tc', 293.15), Tset: numP(p, 'Tset', 323.15),
    mode: mode === 'isotherme' || mode === 'adiabatique' ? mode : 'refroidi',
    wCat: numP(p, 'wCat', 0), force: asForce(strP(p, 'phase', 'auto')), branch: strP(p, 'branch', 'eteint') === 'allume' ? 'allume' : 'eteint',
  };
}

export function reactorResult(ctx: UnitContext, p: Params, inlet: StreamState, stages: CstrOut[], V: number, spec: CstrSpec, rpm: number): UnitResult {
  const { th } = ctx, rx = activeReactions(p, ctx), out = stages[stages.length - 1].out, lim = limitingReactant(inlet.n, rx);
  const Q = stages.reduce((a, s) => a + s.Q, 0), Qr = stages.reduce((a, s) => a + s.Qr, 0), flow = inlet.QL + inlet.QV;
  const alerts = stages.flatMap((s) => reactorAlerts(th, s, spec, inlet.T, numP(p, 'Tmax', 473.15)));
  const metrics = [
    ...(lim >= 0 ? [M('X', `Conversion (${th.comps[lim].name})`, conversion(inlet, out, lim), 'fraction')] : []),
    M('T', 'Température', out.T, 'temperature'), M('tau', 'Temps de passage V/Qe', flow > 0 ? V / flow : 0, 'temps'),
    M('Qr', 'Chaleur dégagée par la réaction', Qr, 'puissance'), M('Q', 'Chaleur reçue', Q, 'puissance'),
    M('Qs', 'Débit volumique de sortie', out.QL + out.QV, 'debitVol'),
  ];
  if (!rx.length) alerts.push(alert('info', 'SANS_REACTION', 'Aucune réaction active dans ce réacteur.'));
  const qt = out.QL + out.QV;
  return result({ out }, { Q, Qr, metrics, alerts, visual: { T: stages.map((s) => s.out.T), level: spec.force === 'G' || out.beta >= 1 ? 0 : 0.8, gas: out.QL > 0 && qt > 0 ? out.QV / qt : 0, rpm } });
}

const COMMON = [
  'Mélange parfait dans chaque cuve : concentrations et température uniformes, égales à celles de la sortie',
  'Convention ENSIC : r_i = ν_i·r ; enthalpie de réaction donnée à 298 K, corrigée en T par les Cp',
  'Tous les régimes permanents entre 160 K et 1600 K sont recherchés ; la branche choisie est retenue',
];
const cstrParams = [
  N('V', 'Volume réactionnel', 'volume', 1, 1e-6, 1e4), N('P', 'Pression', 'pression', 101325, 100, 5e7), ...thermalParams, phaseParam,
  S('branch', 'Branche si plusieurs régimes', 'eteint', [['eteint', 'Basse température (éteint)'], ['allume', 'Haute température (allumé)']]),
  N('wCat', 'Charge en catalyseur', 'masseVol', 0, 0, 3000), N('rpm', 'Agitation (tr/s)', 'none', 1.5, 0, 50), N('Tmax', 'Température limite de sécurité', 'temperature', 473.15, 273.15, 2500), RX,
];

export const cstr: UnitModel = {
  type: 'cstr', label: 'RPA agité', category: 'Réaction', description: 'Réacteur parfaitement agité continu',
  ports: [PIN, POUT], params: cstrParams, assumptions: COMMON,
  solve: ({ in: s }, p, ctx) => {
    const V = numP(p, 'V', 1), spec = cstrSpec(p, s, V, numP(p, 'UA', 0));
    return reactorResult(ctx, p, s, [solveCstr(ctx.th, activeReactions(p, ctx), s, spec)], V, spec, numP(p, 'rpm', 1.5));
  },
  dynamic: tanksDynamic(() => 1, (p) => numP(p, 'V', 1), (p) => numP(p, 'rpm', 1.5)),
  rtd: ({ in: s }, p, _c, res) => ({ volumes: [numP(p, 'V', 1)], Q: res.outlets.out.QL + res.outlets.out.QV || s.QL + s.QV, bypass: 0, Vtotal: numP(p, 'V', 1) }),
};

const nTanks = (p: Params) => Math.max(1, Math.min(50, Math.round(numP(p, 'N', 3))));
export const cstrCascade: UnitModel = {
  type: 'cstr_cascade', label: 'Cascade de N RPA', category: 'Réaction', description: 'Réacteurs agités en série de même volume',
  ports: [PIN, POUT], params: [N('N', 'Nombre de cuves', 'none', 3, 1, 50), ...cstrParams.map((q) => (q.key === 'V' ? { ...q, label: 'Volume total' } : q.key === 'UA' ? { ...q, label: 'UA total' } : q))],
  assumptions: [...COMMON, 'Cuves de volumes et de surfaces d\'échange égaux', 'Quand N augmente, le comportement tend vers celui du réacteur piston'],
  solve: ({ in: s }, p, ctx) => {
    const k = nTanks(p), V = numP(p, 'V', 1), spec = cstrSpec(p, s, V / k, numP(p, 'UA', 0) / k), rx = activeReactions(p, ctx);
    const st: CstrOut[] = [];
    for (let i = 0, cur = s; i < k; i++) { const r = solveCstr(ctx.th, rx, cur, spec); st.push(r); cur = r.out; }
    const res = reactorResult(ctx, p, s, st, V, spec, numP(p, 'rpm', 1.5)), lim = limitingReactant(s.n, rx), x = st.map((_, i) => i + 1);
    res.profiles.push(profile('T', 'Température par cuve', ['Cuve', 'none', x], ['Température', 'temperature'], [{ name: 'T', y: st.map((r) => r.out.T) }]));
    if (lim >= 0) res.profiles.push(profile('X', 'Conversion cumulée', ['Cuve', 'none', x], ['Conversion', 'fraction'], [{ name: ctx.th.comps[lim].name, y: st.map((r) => conversion(s, r.out, lim)) }]));
    return res;
  },
  dynamic: tanksDynamic(nTanks, (p) => numP(p, 'V', 1), (p) => numP(p, 'rpm', 1.5)),
  rtd: (_i, p, _c, res) => { const k = nTanks(p), V = numP(p, 'V', 1), o = res.outlets.out; return { volumes: new Array<number>(k).fill(V / k), Q: o.QL + o.QV, bypass: 0, Vtotal: V }; },
};
