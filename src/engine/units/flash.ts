/** Ballon séparateur gaz-liquide avec entraînement de gouttes et dévésiculeur. */
import { alert, G, M, N, numP, PIN, result, S, strP, when, boolP, type UnitModel } from './base';

export const flashVl: UnitModel = {
  type: 'flash_vl', label: 'Ballon flash G-L', category: 'Séparation', description: 'Séparation vapeur-liquide à l\'équilibre',
  ports: [PIN, { id: 'vap', label: 'Vapeur', dir: 'out' }, { id: 'liq', label: 'Liquide', dir: 'out' }],
  params: [
    S('mode', 'Spécification', 'TP', [['TP', 'Température et pression'], ['PQ', 'Pression et puissance']]),
    when(N('T', 'Température', 'temperature', 320, 150, 1500), (p) => p.mode !== 'PQ'),
    when(N('Q', 'Puissance fournie', 'puissance', 0), (p) => p.mode === 'PQ'),
    N('P', 'Pression', 'pression', 101325, 100, 2e7),
    N('D', 'Diamètre', 'longueur', 1, 0.05, 10), N('Hb', 'Hauteur', 'longueur', 3, 0.1, 40),
    { key: 'demister', label: 'Dévésiculeur', kind: 'bool', default: true },
    N('tLiq', 'Temps de séjour liquide visé', 'temps', 300, 1, 1e5),
  ],
  assumptions: [
    'Équilibre V-L atteint : flash de Rachford-Rice, gaz parfait, Raoult et Henry',
    'Entraînement : vitesse limite de Souders-Brown (K = 0,107 m/s avec dévésiculeur, 0,05 sans) ; fraction de liquide entraînée empirique, 0,1·(u/u_max)^4 bornée à 50 %, divisée par 20 avec dévésiculeur sous la vitesse limite',
    'Constantes de Henry dans l\'eau, appliquées quel que soit le solvant',
  ],
  solve: ({ in: s }, p, { th }) => {
    const P = numP(p, 'P', 101325), D = numP(p, 'D', 1), Hb = numP(p, 'Hb', 3), dem = boolP(p, 'demister', true);
    const st = strP(p, 'mode', 'TP') === 'TP' ? th.streamTP(s.n, numP(p, 'T', 320), P) : th.streamPH(s.n, s.H + numP(p, 'Q', 0), P, s.T);
    const A = (Math.PI * D * D) / 4, rhoL = th.rhoL(st.nL), rhoV = st.QV > 0 ? th.rhoV(st.nV, st.T, P) : 1;
    const uMax = (dem ? 0.107 : 0.05) * Math.sqrt(Math.max(0, rhoL - rhoV) / rhoV), u = st.QV / A, r = u / uMax;
    const both = st.beta > 0 && st.beta < 1;
    let ent = both ? Math.min(0.5, 0.1 * r ** 4) : 0;
    if (dem && r < 1) ent /= 20;
    const drops = st.nL.map((v) => v * ent), nLiq = st.nL.map((v) => v - v * ent);
    const zero = th.zeros();
    const vap = th.build(st.T, P, st.nV.map((v, i) => v + drops[i]), drops, st.nV.slice());
    const liq = th.build(st.T, P, nLiq, nLiq.slice(), zero);
    const level = Math.min(0.95, (liq.QL * numP(p, 'tLiq', 300)) / (A * Hb));
    const alerts = [];
    if (r > 1) alerts.push(alert('critique', 'ENTRAINEMENT', `Vitesse du gaz de ${u.toFixed(2)} m/s, au-dessus de la limite de Souders-Brown (${uMax.toFixed(2)} m/s) : gouttes entraînées. Augmentez le diamètre.`));
    if (level >= 0.95) alerts.push(alert('attention', 'NIVEAU', 'Volume insuffisant pour le temps de séjour liquide demandé.'));
    if (st.beta <= 0) alerts.push(alert('info', 'MONOPHASIQUE', 'Aucune vapeur : le mélange est sous son point de bulle.'));
    if (st.beta >= 1) alerts.push(alert('info', 'MONOPHASIQUE', 'Aucun liquide : le mélange est au-dessus de son point de rosée.'));
    const Fz = s.n.reduce((a, b) => a + b, 0);
    return result({ vap, liq }, {
      Q: vap.H + liq.H - s.H,
      metrics: [
        M('beta', 'Fraction vapeur', st.beta, 'fraction'), M('T', 'Température', st.T, 'temperature'), M('Q', 'Puissance échangée', vap.H + liq.H - s.H, 'puissance'),
        M('Tb', 'Point de bulle', Fz > 0 ? th.bubbleT(s.n, P) : 0, 'temperature'), M('u', 'Vitesse du gaz', u, 'vitesse'), M('umax', 'Vitesse limite', uMax, 'vitesse'),
        M('ent', 'Liquide entraîné', ent, 'fraction'), M('hv', 'Charge hydrostatique', rhoL * G * level * Hb, 'perteCharge'),
      ],
      alerts, visual: { T: [st.T], level: both || st.beta === 0 ? level : 0, gas: st.beta, flood: both ? r : 0 },
    });
  },
};
