/** Lit fluidisé catalytique à deux phases : bulles (court-circuit partiel) et émulsion parfaitement agitée. */
import { activeReactions, alert, conversion, G, limitingReactant, M, N, numP, PIN, POUT, result, RX, S, scale, strP, when, type UnitModel } from './base';
import { reactorAlerts, solveCstr, type CstrSpec } from './reactorCore';

export const fluidizedBed: UnitModel = {
  type: 'fluidized_bed', label: 'Lit fluidisé', category: 'Réaction', description: 'Catalyseur en suspension dans le gaz, avec bulles',
  ports: [PIN, POUT],
  params: [
    N('D', 'Diamètre', 'longueur', 1, 0.02, 20), N('H', 'Hauteur du lit au repos', 'longueur', 1, 0.01, 20), N('dp', 'Diamètre des particules', 'petiteLongueur', 1.5e-4, 1e-5, 0.01), N('rhoS', 'Masse volumique des particules', 'masseVol', 1500, 100, 1e4), N('eps', 'Porosité au minimum de fluidisation', 'fraction', 0.45, 0.35, 0.7),
    S('mode', 'Régime thermique', 'refroidi', [['refroidi', 'Refroidi'], ['adiabatique', 'Adiabatique'], ['isotherme', 'Isotherme']]), when(N('Tset', 'Température imposée', 'temperature', 600, 200, 1500), (p) => p.mode === 'isotherme'), when(N('Tc', 'Température du fluide caloporteur', 'temperature', 500, 200, 1500), (p) => p.mode === 'refroidi'), when(N('UA', 'UA du faisceau', 'UA', 5000, 0, 1e7), (p) => p.mode === 'refroidi'),
    S('branch', 'Branche si plusieurs régimes', 'allume', [['eteint', 'Basse température'], ['allume', 'Haute température']]), N('Tmax', 'Température limite', 'temperature', 800, 300, 2000), RX,
  ],
  assumptions: [
    'Deux phases (Davidson et Harrison) : émulsion isotherme parfaitement agitée, bulles sans réaction ; part court-circuitée = (1 - umf/u0)·exp(-NUT)',
    'umf par Wen et Yu ; taille de bulle de Darton à mi-hauteur ; échange bulle-émulsion Kbc = 4,5·umf/db + 5,85·√Dm·g^¼/db^5/4 (Dm = 2·10⁻⁵ m²/s à 300 K)',
    'Vitesse terminale de chute par la corrélation de Haider et Levenspiel (sphères) ; attrition et entraînement non chiffrés', 'Perte de charge = poids apparent du lit',
  ],
  solve: ({ in: s }, p, ctx) => {
    const { th } = ctx, D = numP(p, 'D', 1), H = numP(p, 'H', 1), dp = numP(p, 'dp', 1.5e-4), rs = numP(p, 'rhoS', 1500), e = numP(p, 'eps', 0.45), A = (Math.PI * D * D) / 4, V = A * H, rx = activeReactions(p, ctx);
    const Q0 = s.QL + s.QV, u0 = Q0 / A, rho = s.m / Q0, mu = th.muV(s.T), Ar = (dp ** 3 * rho * (rs - rho) * G) / mu ** 2;
    const umf = (mu / (rho * dp)) * (Math.sqrt(33.7 ** 2 + 0.0408 * Ar) - 33.7), ds = Math.cbrt(Ar), ut = Math.cbrt((mu * (rs - rho) * G) / rho ** 2) / (18 / ds ** 2 + 0.591 / Math.sqrt(ds));
    const ex = Math.max(0, u0 - umf), db = Math.min(D, Math.max(5 * dp, (0.54 * ex ** 0.4 * (H / 2) ** 0.8) / G ** 0.2)), ub = ex + 0.711 * Math.sqrt(G * db), delta = Math.min(0.75, ex / ub), Dm = 2e-5 * (s.T / 300) ** 1.75 * (1e5 / s.P);
    const Kbc = (4.5 * umf) / db + (5.85 * Math.sqrt(Dm) * G ** 0.25) / db ** 1.25, NTU = (Kbc * H) / ub, by = ex > 0 ? (1 - umf / u0) * Math.exp(-NTU) : 0, W = V * (1 - e) * rs, dP = (W * G) / A;
    const mode = strP(p, 'mode', 'refroidi'), P = Math.max(0.1 * s.P, s.P - dP);
    const spec: CstrSpec = { V, P, UA: numP(p, 'UA', 0), Tc: numP(p, 'Tc', 500), Tset: numP(p, 'Tset', 600), mode: mode === 'isotherme' || mode === 'adiabatique' ? mode : 'refroidi', wCat: W / V, force: 'G', branch: strP(p, 'branch', 'allume') === 'eteint' ? 'eteint' : 'allume', homog: e };
    const c = solveCstr(th, rx, scale(s, 1 - by), spec), n = c.out.n.map((v, i) => v + by * s.n[i]), out = th.streamPH(n, c.out.H + by * s.H, P, c.out.T, 'G'), lim = limitingReactant(s.n, rx);
    const alerts = reactorAlerts(th, c, spec, s.T, numP(p, 'Tmax', 800));
    if (u0 < umf) alerts.push(alert('attention', 'NON_FLUIDISE', `Vitesse de ${u0.toFixed(3)} m/s inférieure au minimum de fluidisation (${umf.toFixed(3)} m/s) : le lit reste fixe et le modèle ne s'applique plus.`));
    if (u0 > ut) alerts.push(alert('critique', 'ENTRAINEMENT', `Vitesse de ${u0.toFixed(2)} m/s supérieure à la vitesse terminale des grains (${ut.toFixed(2)} m/s) : catalyseur entraîné hors du lit.`));
    if (dP > 0.9 * s.P) alerts.push(alert('critique', 'PRESSION', 'La pression d\'entrée ne suffit pas à soutenir le lit.'));
    if (s.beta < 1) alerts.push(alert('attention', 'LIQUIDE', 'Du liquide est présent à l\'entrée : le modèle suppose un gaz.'));
    return result({ out }, {
      Q: c.Q, Qr: c.Qr, alerts,
      metrics: [
        ...(lim >= 0 ? [M('X', `Conversion (${th.comps[lim].name})`, conversion(s, out, lim), 'fraction')] : []), M('T', 'Température du lit', c.out.T, 'temperature'), M('u', 'Vitesse superficielle', u0, 'vitesse'), M('umf', 'Minimum de fluidisation', umf, 'vitesse'), M('ut', 'Vitesse terminale', ut, 'vitesse'),
        M('db', 'Diamètre des bulles', db, 'petiteLongueur'), M('by', 'Gaz court-circuité', by, 'fraction'), M('dP', 'Perte de charge', dP, 'perteCharge'), M('mcat', 'Masse de catalyseur', W, 'masse'), M('Qr', 'Chaleur dégagée', c.Qr, 'puissance'), M('Q', 'Chaleur reçue', c.Q, 'puissance'),
      ],
      visual: { T: [c.out.T], level: Math.min(0.95, 0.4 / (1 - delta)), gas: u0 > umf ? Math.max(0.02, delta) : 0 },
    });
  },
  rtd: ({ in: s }, p, _c, r) => { const by = r.metrics.find((m) => m.key === 'by')?.value ?? 0, V = (Math.PI / 4) * numP(p, 'D', 1) ** 2 * numP(p, 'H', 1) * numP(p, 'eps', 0.45); return { volumes: [V], Q: s.QL + s.QV, bypass: by, Vtotal: V }; },
};
