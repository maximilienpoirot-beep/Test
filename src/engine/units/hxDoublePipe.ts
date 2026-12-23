import { alert, M, N, numP, profile, result, S, strP, when, type UnitModel, type PortSpec } from './base';
import { pipeFilm, solveHx } from './hxCore';

export const HX_PORTS: PortSpec[] = [
  { id: 'hin', label: 'Entrée chaude', dir: 'in', required: true }, { id: 'cin', label: 'Entrée froide', dir: 'in', required: true },
  { id: 'hout', label: 'Sortie chaude', dir: 'out' }, { id: 'cout', label: 'Sortie froide', dir: 'out' },
];

export const hxDoublePipe: UnitModel = {
  type: 'hx_double_pipe', label: 'Échangeur double tube', category: 'Échange', description: 'Tubes concentriques à contre-courant ou co-courant',
  ports: HX_PORTS,
  params: [
    S('config', 'Circulation', 'contre', [['contre', 'Contre-courant'], ['co', 'Co-courant']]),
    N('L', 'Longueur', 'longueur', 20, 0.1, 5000), N('Di', 'Diamètre intérieur du tube', 'petiteLongueur', 0.04, 0.002, 1), N('De', 'Diamètre de l\'enveloppe', 'petiteLongueur', 0.065, 0.004, 2),
    S('uMode', 'Coefficient global U', 'calcule', [['calcule', 'Calculé (Colburn)'], ['impose', 'Imposé']]),
    when(N('U', 'U imposé', 'U', 800, 1, 20000), (p) => p.uMode === 'impose'), when(N('Rf', 'Résistance d\'encrassement (m²·K/W)', 'none', 2e-4, 0, 0.1), (p) => p.uMode !== 'impose'),
  ],
  assumptions: [
    'Régime permanent, pertes thermiques externes nulles, U uniforme sur la longueur',
    'Fluide chaud dans le tube, fluide froid dans l\'espace annulaire (Dh = De - Di) ; épaisseur de paroi négligée',
    'Colburn Nu = 0,023·Re^0,8·Pr^1/3 (Re > 10 000), Nu = 3,66 en laminaire, interpolation linéaire entre les deux',
    'Coefficient fixé à 3000 W/m²/K côté diphasique : ordre de grandeur, pas une corrélation d\'ébullition ou de condensation',
  ],
  solve: ({ hin, cin }, p, { th }) => {
    const L = numP(p, 'L', 20), Di = numP(p, 'Di', 0.04), De = Math.max(Di * 1.05, numP(p, 'De', 0.065)), A = Math.PI * Di * L;
    const t = pipeFilm(th, hin, { Dh: Di, area: (Math.PI * Di * Di) / 4, heating: false });
    const a = pipeFilm(th, cin, { Dh: De - Di, area: (Math.PI * (De * De - Di * Di)) / 4, heating: true });
    const U = strP(p, 'uMode', 'calcule') === 'impose' ? numP(p, 'U', 800) : t.h > 0 && a.h > 0 ? 1 / (1 / t.h + 1 / a.h + numP(p, 'Rf', 0)) : 0;
    const cfg = strP(p, 'config', 'contre') === 'co' ? 'co' : 'contre';
    const r = solveHx(th, hin, cin, U * A, cfg, { dPh: t.dPperM * L, dPc: a.dPperM * L });
    const alerts = [];
    if (cin.T > hin.T) alerts.push(alert('attention', 'INVERSION', 'Le fluide « chaud » est plus froid que l\'autre : le flux de chaleur est inversé.'));
    if (Math.min(t.Re, a.Re) < 2300 && r.Q !== 0) alerts.push(alert('info', 'LAMINAIRE', 'Écoulement laminaire d\'un côté : transfert médiocre.'));
    if (t.dPperM * L > 0.3 * hin.P || a.dPperM * L > 0.3 * cin.P) alerts.push(alert('attention', 'PERTE_CHARGE', 'Perte de charge supérieure à 30 % de la pression d\'entrée.'));
    const x = r.x.map((v) => v * L);
    return result({ hout: r.hot, cout: r.cold }, {
      metrics: [
        M('Q', 'Puissance échangée', r.Q, 'puissance'), M('U', 'Coefficient global U', U, 'U'), M('A', 'Surface d\'échange', A, 'surface'), M('eps', 'Efficacité ε', r.eps, 'fraction'), M('NTU', 'NUT', r.NTU, 'none'),
        M('dTlm', 'Écart moyen ΔT', r.dTlm, 'dT'), M('Reh', 'Reynolds tube', t.Re, 'none'), M('Rec', 'Reynolds annulaire', a.Re, 'none'), M('dPh', 'Perte de charge tube', t.dPperM * L, 'perteCharge'), M('dPc', 'Perte de charge annulaire', a.dPperM * L, 'perteCharge'),
      ],
      profiles: [profile('T', 'Profil de température', ['Position depuis l\'entrée chaude', 'longueur', x], ['Température', 'temperature'], [{ name: 'Fluide chaud', y: r.Th }, { name: 'Fluide froid', y: r.Tc }])],
      alerts, visual: { T: r.Th, T2: r.Tc },
    });
  },
};
