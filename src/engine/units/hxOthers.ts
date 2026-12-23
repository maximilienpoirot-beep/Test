/** Échangeurs à calandre, à plaques et aéroréfrigérant : UA par corrélations simplifiées, thermique par le noyau commun. */
import type { StreamState, UnitResult } from '../schema';
import type { Thermo } from '../thermo';
import { clamp } from '../numerics';
import { alert, M, N, numP, PIN, POUT, profile, result, S, strP, when, type UnitModel } from './base';
import { HX_PORTS } from './hxDoublePipe';
import { effectiveness, pipeFilm, solveHx, type HxOut } from './hxCore';

const U_IMP = [S('uMode', 'Coefficient global U', 'calcule', [['calcule', 'Calculé'], ['impose', 'Imposé']]), when(N('U', 'U imposé', 'U', 800, 1, 20000), (p) => p.uMode === 'impose'), when(N('Rf', 'Résistance d\'encrassement (m²·K/W)', 'none', 3e-4, 0, 0.1), (p) => p.uMode !== 'impose')];

/** Propriétés moyennes d'un courant, phase dominante */
function props(th: Thermo, s: StreamState) {
  const Q = s.QL + s.QV, gas = s.beta > 0.5, rho = s.m / (Q || 1), mu = gas ? th.muV(s.T) : th.muL(s.nL, s.T), lam = gas ? th.lambdaV(s.T) : th.lambdaL(s.n), cp = th.cpFlow(s) / (s.m || 1);
  return { Q, rho, mu, lam, cp, Pr: (cp * mu) / lam, two: s.beta > 0.01 && s.beta < 0.99 };
}
function finish(r: HxOut, hin: StreamState, cin: StreamState, U: number, A: number, extra: { metrics: UnitResult['metrics']; alerts: UnitResult['alerts'] }, dPh: number, dPc: number, note: string): UnitResult {
  const { alerts } = extra;
  if (cin.T > hin.T) alerts.push(alert('attention', 'INVERSION', 'Le fluide « chaud » est plus froid que l\'autre : le flux de chaleur est inversé.'));
  if (dPh > 0.3 * hin.P || dPc > 0.3 * cin.P) alerts.push(alert('attention', 'PERTE_CHARGE', 'Perte de charge supérieure à 30 % de la pression d\'entrée.'));
  return result({ hout: r.hot, cout: r.cold }, {
    metrics: [M('Q', 'Puissance échangée', r.Q, 'puissance'), M('U', 'Coefficient global U', U, 'U'), M('A', 'Surface d\'échange', A, 'surface'), M('eps', 'Efficacité ε', r.eps, 'fraction'), M('NTU', 'NUT', r.NTU, 'none'), ...extra.metrics, M('dPh', 'Perte de charge côté chaud', dPh, 'perteCharge'), M('dPc', 'Perte de charge côté froid', dPc, 'perteCharge')],
    profiles: [profile('T', note, ['Fraction de la surface', 'fraction', r.x], ['Température', 'temperature'], [{ name: 'Fluide chaud', y: r.Th }, { name: 'Fluide froid', y: r.Tc }])], alerts, visual: { T: r.Th, T2: r.Tc },
  });
}
const overall = (p: Parameters<UnitModel['solve']>[1], h1: number, h2: number) => (strP(p, 'uMode', 'calcule') === 'impose' ? numP(p, 'U', 800) : h1 > 0 && h2 > 0 ? 1 / (1 / h1 + 1 / h2 + numP(p, 'Rf', 0)) : 0);

export const hxShellTube: UnitModel = {
  type: 'hx_shell_tube', label: 'Échangeur tubes-calandre', category: 'Échange', description: 'Faisceau tubulaire, chicanes et passes multiples', ports: HX_PORTS,
  params: [
    N('nt', 'Nombre de tubes', 'none', 120, 1, 1e5), N('L', 'Longueur des tubes', 'longueur', 4, 0.1, 30), N('Di', 'Diamètre intérieur des tubes', 'petiteLongueur', 0.016, 0.003, 0.2), N('Do', 'Diamètre extérieur des tubes', 'petiteLongueur', 0.02, 0.004, 0.25), N('Ds', 'Diamètre de la calandre', 'petiteLongueur', 0.4, 0.05, 5),
    N('passes', 'Passes côté tubes', 'none', 2, 1, 16), N('shells', 'Calandres en série', 'none', 1, 1, 10), N('baffles', 'Nombre de chicanes', 'none', 8, 1, 200), N('leak', 'Débit de fuite et de bipasse', 'fraction', 0.2, 0, 0.9), ...U_IMP,
  ],
  assumptions: [
    'Fluide chaud dans les tubes, fluide froid dans la calandre ; répartition uniforme entre tubes',
    'Côté tubes : Colburn. Côté calandre : Kern simplifié, Nu = 0,36·Re^0,55·Pr^1/3 (2 000 < Re < 10⁶), chicanes à 25 %, pas triangulaire 1,25·Do',
    'Fuites et bipasse : la fraction indiquée ne participe pas au film côté calandre, sans correction détaillée de Bell-Delaware',
    'Multipasse : ε-NUT de l\'échangeur 1-2n (Bowman), traduit en surface équivalente à contre-courant ; le profil tracé est celui de cet équivalent',
    'Passes impaires supérieures à 1 traitées comme 1-2n ; calandres supposées identiques et en série',
  ],
  solve: ({ hin, cin }, p, { th }) => {
    const nt = Math.max(1, Math.round(numP(p, 'nt', 120))), L = numP(p, 'L', 4), Di = numP(p, 'Di', 0.016), Do = Math.max(Di * 1.02, numP(p, 'Do', 0.02)), Ds = numP(p, 'Ds', 0.4), np = Math.max(1, Math.round(numP(p, 'passes', 2))), ns = Math.max(1, Math.round(numP(p, 'shells', 1))), nb = Math.max(1, Math.round(numP(p, 'baffles', 8))), leak = clamp(numP(p, 'leak', 0.2), 0, 0.9);
    const A = nt * Math.PI * Do * L * ns, t = pipeFilm(th, hin, { Dh: Di, area: ((Math.PI * Di * Di) / 4) * (nt / np), heating: false });
    const B = L / (nb + 1), pt = 1.25 * Do, As = (Ds * (pt - Do) * B) / pt, De = (4 * (0.433 * pt * pt - (Math.PI * Do * Do) / 8)) / ((Math.PI * Do) / 2), q = props(th, cin), Gs = (cin.m * (1 - leak)) / As, Re = (Gs * De) / q.mu;
    const Nu = Re > 0 ? Math.max(3.66, 0.36 * Re ** 0.55 * Math.cbrt(q.Pr)) : 0, hs = q.two ? 3000 : (Nu * q.lam) / De, U = overall(p, t.h * (Di / Do), hs);
    const f = Re > 0 ? 1.44 * Re ** -0.3 : 0, us = Gs / q.rho, dPc = (f * Ds * (nb + 1) * ns * q.rho * us * us) / (2 * De), dPh = (t.dPperM * L * np + (np > 1 ? 4 * np * 0.5 * (hin.m / (hin.QL + hin.QV || 1)) * t.u * t.u : 0)) * ns;
    const r = solveHx(th, hin, cin, U * A, np === 1 ? 'contre' : 'passes', { shells: ns, dPh, dPc }), cc = effectiveness('contre', r.NTU, r.Cr), F = r.NTU > 0 && cc < 1 ? r.eps / cc : 1, alerts = [];
    if (F < 0.8 && np > 1) alerts.push(alert('attention', 'CROISEMENT', `Les passes multiples ramènent l'efficacité à ${(100 * F).toFixed(0)} % de celle du contre-courant : ajoutez une calandre en série ou réduisez les passes.`));
    if (t.u > 0 && hin.beta < 0.5 && t.u < 0.5) alerts.push(alert('info', 'VITESSE', `Vitesse de ${t.u.toFixed(2)} m/s dans les tubes : encrassement favorisé sous 0,5 m/s.`));
    if (B < Ds / 5) alerts.push(alert('info', 'CHICANES', 'Chicanes plus rapprochées que Ds/5 : la corrélation de Kern est hors domaine.'));
    const bundle = Do * Math.sqrt((nt * 0.866 * 1.25 ** 2 * 4) / Math.PI);
    if (bundle > Ds) alerts.push(alert('attention', 'FAISCEAU', `Le faisceau demande environ ${(bundle * 1000).toFixed(0)} mm : il n'entre pas dans la calandre.`));
    return finish(r, hin, cin, U, A, { alerts, metrics: [M('ut', 'Vitesse dans les tubes', t.u, 'vitesse'), M('us', 'Vitesse côté calandre', us, 'vitesse'), M('Ret', 'Reynolds tubes', t.Re, 'none'), M('Res', 'Reynolds calandre', Re, 'none'), M('F', 'Rapport au contre-courant', F, 'fraction')] }, dPh, dPc, np === 1 ? 'Profil à contre-courant' : 'Profil équivalent à contre-courant');
  },
};

export const hxPlate: UnitModel = {
  type: 'hx_plate', label: 'Échangeur à plaques', category: 'Échange', description: 'Plaques à chevrons, contre-courant', ports: HX_PORTS,
  params: [N('Np', 'Nombre de plaques', 'none', 41, 3, 1000), N('Lp', 'Hauteur utile des plaques', 'longueur', 1, 0.1, 4), N('w', 'Largeur utile', 'longueur', 0.4, 0.05, 2), N('b', 'Écartement', 'petiteLongueur', 0.003, 0.001, 0.02), N('chevron', 'Angle des chevrons (degrés)', 'none', 60, 25, 65), ...U_IMP],
  assumptions: [
    'Un seul passage à contre-courant, débit réparti également entre canaux, effets de bord négligés', 'Nu = 0,26·(β/30)^0,6·Re^0,65·Pr^0,4 : forme simplifiée des corrélations de Kumar et de Muley et Manglik (Re > 400) ; Nu ≥ 4 en laminaire',
    'Frottement f = 0,8·(β/30)^1,8·Re^-0,2 : ordre de grandeur, variable selon le fabricant ; surface développée = 1,17 fois la surface projetée',
  ],
  solve: ({ hin, cin }, p, { th }) => {
    const n = Math.max(3, Math.round(numP(p, 'Np', 41))), Lp = numP(p, 'Lp', 1), w = numP(p, 'w', 0.4), b = numP(p, 'b', 0.003), be = clamp(numP(p, 'chevron', 60), 25, 65), A = (n - 2) * Lp * w * 1.17, Dh = (2 * b) / 1.17;
    const side = (s: StreamState, ch: number) => { const q = props(th, s), u = q.Q / (ch * w * b), Re = (q.rho * u * Dh) / q.mu, Nu = Math.max(4, 0.26 * (be / 30) ** 0.6 * Math.max(Re, 1e-9) ** 0.65 * Math.max(q.Pr, 1e-9) ** 0.4); return { u, Re, h: q.two ? 5000 : (Nu * q.lam) / Dh, dP: Re > 0 ? (0.8 * (be / 30) ** 1.8 * Math.max(Re, 10) ** -0.2 * 2 * q.rho * u * u * Lp) / Dh : 0 }; };
    const h = side(hin, Math.ceil((n - 1) / 2)), c = side(cin, Math.floor((n - 1) / 2)), U = overall(p, h.h, c.h), r = solveHx(th, hin, cin, U * A, 'contre', { dPh: h.dP, dPc: c.dP }), alerts = [];
    if (Math.min(h.Re, c.Re) < 400) alerts.push(alert('info', 'LAMINAIRE', 'Reynolds inférieur à 400 dans un canal : corrélation hors domaine.'));
    if (Math.max(hin.P, cin.P) > 2.5e6) alerts.push(alert('attention', 'PRESSION', 'Pression supérieure à 25 bar : au-delà de la tenue usuelle des plaques à joints.'));
    return finish(r, hin, cin, U, A, { alerts, metrics: [M('uh', 'Vitesse côté chaud', h.u, 'vitesse'), M('uc', 'Vitesse côté froid', c.u, 'vitesse'), M('Reh', 'Reynolds côté chaud', h.Re, 'none'), M('Rec', 'Reynolds côté froid', c.Re, 'none')] }, h.dP, c.dP, 'Profil à contre-courant');
  },
};

export const airCooler: UnitModel = {
  type: 'air_cooler', label: 'Aéroréfrigérant', category: 'Échange', description: 'Tubes à ailettes refroidis par ventilateurs', ports: [PIN, POUT],
  params: [N('Tair', 'Température de l\'air ambiant', 'temperature', 298.15, 230, 330), N('A', 'Surface nue des tubes', 'surface', 60, 0.1, 1e5), N('U', 'U rapporté à la surface nue', 'U', 450, 5, 2000), N('Af', 'Surface frontale', 'surface', 12, 0.1, 1e4), N('v', 'Vitesse frontale de l\'air', 'vitesse', 3, 0, 8)],
  assumptions: [
    'Courants croisés, deux fluides non brassés (ε-NUT) ; U proportionnel à v^0,5 autour de 3 m/s, valeur imposée par l\'utilisateur', 'Air sec à 1 atm, Cp = 1007 J/kg/K ; la chaleur cédée à l\'air est comptée comme un échange avec l\'extérieur',
    'Perte de charge côté air 40·v^1,8 Pa et rendement de ventilateur 0,6 : ordres de grandeur',
  ],
  solve: ({ in: s }, p, { th }) => {
    const Ta = numP(p, 'Tair', 298.15), v = numP(p, 'v', 3), Af = numP(p, 'Af', 12), rho = 101325 / (287 * Ta), ma = rho * v * Af, Ca = ma * 1007, A = numP(p, 'A', 60), U = numP(p, 'U', 450) * Math.sqrt(v / 3);
    // Chaleur maximale côté procédé : flash à la température de l'air, condensation comprise
    const Qp = s.H - th.streamTP(s.n, Ta, s.P).H, Qa = Ca * (s.T - Ta), dT = s.T - Ta, lo = Math.min(Math.abs(Qp), Math.abs(Qa)), Cr = lo / (Math.max(Math.abs(Qp), Math.abs(Qa)) || 1);
    const NTU = Math.abs(dT) > 1e-9 && lo > 0 ? (U * A) / (lo / Math.abs(dT)) : 0, eps = effectiveness('croise', NTU, Cr), Q = eps * lo * Math.sign(dT), out = th.streamPH(s.n, s.H - Q, s.P, s.T), Tao = Ca > 0 ? Ta + Q / Ca : Ta, fan = (40 * v ** 1.8 * v * Af) / 0.6, alerts = [];
    if (v <= 0) alerts.push(alert('attention', 'VENTILATEUR', 'Ventilateurs à l\'arrêt : la convection naturelle n\'est pas modélisée.'));
    if (out.T - Ta < 8 && dT > 0) alerts.push(alert('info', 'PINCEMENT', 'Sortie à moins de 8 K de l\'air ambiant : surface mal utilisée.'));
    return result({ out }, { Q: -Q, metrics: [M('Q', 'Chaleur cédée à l\'air', Q, 'puissance'), M('T', 'Température de sortie', out.T, 'temperature'), M('Ta', 'Température de l\'air chaud', Tao, 'temperature'), M('eps', 'Efficacité ε', eps, 'fraction'), M('NTU', 'NUT', NTU, 'none'), M('ma', 'Débit d\'air', ma, 'debitMasse'), M('fan', 'Puissance des ventilateurs', fan, 'puissance')], alerts, visual: { T: [s.T, out.T], T2: [Ta, Tao], rpm: v * 1.6 } });
  },
};

export const reboilerCondenser: UnitModel = {
  type: 'reboiler_condenser', label: 'Évapo-condenseur', category: 'Échange', description: 'Thermosiphon : un fluide intermédiaire bout puis se condense', ports: HX_PORTS,
  params: [
    N('UAb', 'UA du rebouilleur', 'UA', 8000, 1, 1e8), N('UAc', 'UA du condenseur', 'UA', 8000, 1, 1e8), S('fluid', 'Fluide intermédiaire', 'eau', [['eau', 'Eau'], ['methanol', 'Méthanol'], ['ammoniac', 'Ammoniac']]),
    N('dh', 'Dénivelé moteur', 'longueur', 2, 0.1, 30), N('Pmax', 'Pression de service maximale', 'pression', 6e5, 1000, 5e7),
  ],
  assumptions: [
    'Le condenseur fixe la pression : elle flotte jusqu\'à ce que chaleur bouillie = chaleur condensée, à température intermédiaire uniforme', 'ε-NUT à fluide isotherme de chaque côté ; UA constants, fluide intermédiaire pur et saturé, sans incondensables', 'Circulation : la hauteur motrice est comparée à une perte de charge forfaitaire de 5 kPa, sans calcul détaillé de l\'écoulement diphasique',
  ],
  solve: ({ hin, cin }, p, { th }) => {
    const F = { eau: { A: 10.196, B: 1730.63, C: -39.724, M: 0.018, dH: 40660, rho: 950 }, methanol: { A: 10.206, B: 1582.27, C: -33.424, M: 0.032, dH: 35210, rho: 760 }, ammoniac: { A: 9.4854, B: 926.13, C: -32.98, M: 0.017, dH: 21000, rho: 600 } }[strP(p, 'fluid', 'eau') as 'eau' | 'methanol' | 'ammoniac'];
    // Chaleur échangée avec un fluide isotherme Ti : solution exacte ε = 1 - exp(-NUT) si Cp est constant
    const side = (s: StreamState, Ti: number, UA: number) => { const Qm = s.H - th.streamTP(s.n, Ti, s.P).H, d = s.T - Ti; return Math.abs(d) < 1e-12 ? 0 : Qm * (1 - Math.exp(-UA / Math.max(1e-9, Qm / d))); };
    let lo = Math.min(hin.T, cin.T), hi = Math.max(hin.T, cin.T);
    if (hin.m <= 0 || cin.m <= 0) return result({ hout: hin, cout: cin }, { alerts: [alert('attention', 'ARRET_PARTIEL', 'Un des deux fluides ne circule pas : aucun échange.')] });
    for (let k = 0; k < 80; k++) { const m = 0.5 * (lo + hi); if (side(hin, m, numP(p, 'UAb', 0)) + side(cin, m, numP(p, 'UAc', 0)) > 0) lo = m; else hi = m; }
    const Ti = 0.5 * (lo + hi), Q = hin.T > cin.T ? Math.max(0, side(hin, Ti, numP(p, 'UAb', 0))) : 0, Pi = Ti + F.C > 5 ? 10 ** (F.A - F.B / (Ti + F.C)) : 0, mv = (Q / F.dH) * F.M, head = F.rho * 9.81 * numP(p, 'dh', 2), alerts = [];
    const hot = th.streamPH(hin.n, hin.H - Q, hin.P, hin.T), cold = th.streamPH(cin.n, cin.H + Q, cin.P, cin.T);
    if (hin.T <= cin.T) alerts.push(alert('attention', 'DIODE', 'La source est plus froide que le puits : le thermosiphon ne s\'amorce pas (diode thermique).'));
    if (Pi > numP(p, 'Pmax', 6e5)) alerts.push(alert('critique', 'SURPRESSION', `Pression intermédiaire de ${(Pi / 1e5).toFixed(1)} bar, au-dessus de la pression de service.`));
    if (head < 5000) alerts.push(alert('attention', 'CIRCULATION', 'Dénivelé moteur insuffisant pour garantir la circulation naturelle.'));
    const r = result({ hout: hot, cout: cold }, { metrics: [M('Q', 'Puissance transférée', Q, 'puissance'), M('Ti', 'Température intermédiaire', Ti, 'temperature'), M('Pi', 'Pression intermédiaire', Pi, 'pression'), M('mv', 'Vapeur circulante', mv, 'debitMasse'), M('head', 'Pression motrice', head, 'perteCharge')], alerts, visual: { T: [hin.T, hot.T], T2: [cin.T, cold.T], Ti, gas: Q > 0 ? 0.7 : 0 } });
    return r;
  },
};
