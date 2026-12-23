/** Alimentation, sortie, mélangeur, diviseur, pompe/compresseur, vanne. */
import type { StreamState } from '../schema';
import { R, type ForcePhase } from '../thermo';
import { alert, G, M, N, numP, PIN, POUT, recP, result, S, strP, type UnitModel } from './base';

export const feed: UnitModel = {
  type: 'feed', label: 'Alimentation', category: 'Boucles & Utilitaires', description: 'Source de matière à T, P et composition fixées',
  ports: [POUT],
  params: [
    N('T', 'Température', 'temperature', 298.15, 150, 2000), N('P', 'Pression', 'pression', 101325, 100, 5e7),
    { key: 'flows', label: 'Débits molaires', kind: 'composition', default: { eau: 1 } },
    S('phase', 'État physique', 'auto', [['auto', 'Équilibre V-L (flash)'], ['L', 'Liquide imposé'], ['G', 'Gaz imposé']]),
  ],
  assumptions: ['Débit, température, pression et composition constants', 'Répartition des phases par flash isotherme, sauf si elle est imposée'],
  solve: (_i, p, { th }) => {
    const n = th.zeros();
    for (const [id, v] of Object.entries(recP(p, 'flows'))) if (id in th.idx) n[th.idx[id]] = Math.max(0, v);
    const ph = strP(p, 'phase', 'auto');
    const out = th.streamTP(n, numP(p, 'T', 298.15), numP(p, 'P', 101325), ph === 'L' || ph === 'G' ? (ph as ForcePhase) : undefined);
    return result({ out }, { alerts: out.m > 0 ? [] : [alert('attention', 'VIDE', 'Alimentation sans débit.')] });
  },
};

export const product: UnitModel = {
  type: 'product', label: 'Sortie', category: 'Boucles & Utilitaires', description: 'Courant quittant le procédé',
  ports: [PIN], params: [], assumptions: ['Puits de matière : aucune transformation'],
  solve: ({ in: s }) => result({}, { visual: { T: [s.T], level: s.beta < 0.5 ? 0.6 : 0 }, metrics: [M('m', 'Débit massique', s.m, 'debitMasse'), M('T', 'Température', s.T, 'temperature')] }),
};

export const mixer: UnitModel = {
  type: 'mixer', label: 'Mélangeur', category: 'Boucles & Utilitaires', description: 'Jonction adiabatique de deux ou trois courants',
  ports: [{ id: 'in1', label: 'Entrée 1', dir: 'in', required: true }, { id: 'in2', label: 'Entrée 2', dir: 'in' }, { id: 'in3', label: 'Entrée 3', dir: 'in' }, POUT],
  params: [],
  assumptions: ['Mélange parfait et adiabatique', 'Pression de sortie égale à la plus faible des pressions d\'entrée', 'Enthalpie de mélange négligée (solution idéale)'],
  solve: (inp, _p, { th }) => {
    const act = Object.values(inp).filter((s) => s.m > 0);
    const n = th.zeros();
    let H = 0;
    for (const s of act) { s.n.forEach((v, i) => { n[i] += v; }); H += s.H; }
    const mt = act.reduce((a, s) => a + s.m, 0);
    const P = Math.min(...act.map((s) => s.P)), Tg = act.reduce((a, s) => a + s.T * s.m, 0) / (mt || 1);
    const out = th.streamPH(n, H, P, Tg);
    const dP = Math.max(...act.map((s) => s.P)) - P;
    return result({ out }, {
      metrics: [M('T', 'Température de mélange', out.T, 'temperature'), M('beta', 'Fraction vapeur', out.beta, 'fraction')],
      alerts: dP > 0.05 * P ? [alert('info', 'PRESSION', `Courants à des pressions différentes (écart ${(dP / 1e5).toFixed(2)} bar) : détente à la plus basse.`)] : [],
      visual: { T: [out.T], gas: out.beta },
    });
  },
};

const scale = (s: StreamState, k: number): StreamState => ({
  ...s, n: s.n.map((v) => v * k), nL: s.nL.map((v) => v * k), nV: s.nV.map((v) => v * k), H: s.H * k, m: s.m * k, QL: s.QL * k, QV: s.QV * k,
});

export const splitter: UnitModel = {
  type: 'splitter', label: 'Diviseur / Purge', category: 'Boucles & Utilitaires', description: 'Sépare un courant en deux flux de même composition',
  ports: [PIN, { id: 'out1', label: 'Principal', dir: 'out' }, { id: 'out2', label: 'Purge', dir: 'out' }],
  params: [N('purge', 'Fraction purgée', 'fraction', 0.1, 0, 1)],
  assumptions: ['Composition, température et pression identiques dans les deux sorties'],
  solve: ({ in: s }, p) => {
    const f = Math.min(1, Math.max(0, numP(p, 'purge', 0.1)));
    return result({ out1: scale(s, 1 - f), out2: scale(s, f) }, { metrics: [M('p', 'Débit purgé', s.m * f, 'debitMasse')], visual: { T: [s.T] } });
  },
};

export const pump: UnitModel = {
  type: 'pump_compressor', label: 'Pompe / Compresseur', category: 'Boucles & Utilitaires', description: 'Élève la pression d\'un liquide ou d\'un gaz',
  ports: [PIN, POUT],
  params: [
    N('Pout', 'Pression de refoulement', 'pression', 3e5, 100, 5e7), N('eta', 'Rendement propre η', 'fraction', 0.7, 0.05, 1),
    N('etaM', 'Rendement du moteur', 'fraction', 0.9, 0.05, 1),
    N('zAsp', 'Charge statique à l\'aspiration', 'longueur', 2, -10, 50), N('NPSHr', 'NPSH requis', 'longueur', 2.5, 0, 30),
  ],
  assumptions: [
    'Liquide : pression motrice ΔPm = Pm/Q, puissance sur l\'arbre Pa = Pm/η (notations du COURS POMPE FITI 25-26)',
    'Gaz : compression isentropique de gaz parfait corrigée par η ; γ évalué à l\'aspiration',
    'Toute la puissance sur l\'arbre est transmise au fluide ; pertes de charge d\'aspiration négligées dans le NPSH',
  ],
  solve: ({ in: s }, p, { th }) => {
    const P2 = numP(p, 'Pout', 3e5), eta = numP(p, 'eta', 0.7), F = s.n.reduce((a, b) => a + b, 0);
    const alerts = [], metrics = [];
    let Pm: number;
    if (s.beta > 0.5) {
      const cp = th.cpFlow(s) / F, k = R / cp;
      Pm = F * cp * s.T * (Math.pow(P2 / s.P, k) - 1);
      metrics.push(M('tau', 'Taux de compression', P2 / s.P, 'none'));
      if (P2 / s.P > 4) alerts.push(alert('attention', 'TAUX', 'Taux de compression supérieur à 4 : prévoyez plusieurs étages avec réfrigération intermédiaire.'));
      if (s.beta < 0.999) alerts.push(alert('attention', 'GOUTTES', 'Gouttelettes à l\'aspiration du compresseur : placez un séparateur en amont.'));
    } else {
      const rho = th.rhoL(s.n);
      Pm = (s.QL + s.QV) * (P2 - s.P);
      const npsh = (s.P - Math.min(s.P, th.bubbleP(s.n, s.T))) / (rho * G) + numP(p, 'zAsp', 2);
      metrics.push(M('dH', 'Charge motrice ΔHm', (P2 - s.P) / (rho * G), 'longueur'), M('NPSHd', 'NPSH disponible', npsh, 'longueur'));
      if (npsh < numP(p, 'NPSHr', 2.5)) alerts.push(alert('critique', 'CAVITATION', `NPSH disponible (${npsh.toFixed(1)} m) inférieur au NPSH requis : cavitation.`));
    }
    const W = Pm >= 0 ? Pm / eta : Pm * eta;
    if (P2 < s.P) alerts.push(alert('attention', 'DETENTE', 'Refoulement inférieur à l\'aspiration : la machine fonctionne en turbine.'));
    const out = th.streamPH(s.n, s.H + W, P2, s.T);
    metrics.push(M('Pm', 'Puissance motrice Pm', Pm, 'puissance'), M('Pa', 'Puissance sur l\'arbre Pa', W, 'puissance'), M('Pe', 'Puissance électrique', W / numP(p, 'etaM', 0.9), 'puissance'), M('T', 'Température de refoulement', out.T, 'temperature'));
    return result({ out }, { W, metrics, alerts, visual: { T: [s.T, out.T], rpm: s.m > 0 ? 1450 / 60 : 0 } });
  },
};

export const valve: UnitModel = {
  type: 'valve', label: 'Vanne', category: 'Boucles & Utilitaires', description: 'Détente isenthalpique',
  ports: [PIN, POUT],
  params: [N('Pout', 'Pression aval', 'pression', 101325, 100, 5e7)],
  assumptions: ['Détente isenthalpique (Joule-Thomson nul pour un gaz parfait)', 'Vaporisation éventuelle calculée par flash PH'],
  solve: ({ in: s }, p, { th }) => {
    const P2 = Math.min(s.P, numP(p, 'Pout', 101325));
    const out = th.streamPH(s.n, s.H, P2, s.T), dP = s.P - P2, rho = s.m / (s.QL + s.QV || 1);
    const Kv = dP > 0 ? (s.QL + s.QV) * 3600 * Math.sqrt((rho / 1000) / (dP / 1e5)) : 0;
    const alerts = [];
    if (numP(p, 'Pout', 0) > s.P) alerts.push(alert('attention', 'VANNE', 'La pression aval demandée dépasse la pression amont : vanne sans effet.'));
    if (s.beta < 0.01 && out.beta > 0.01) alerts.push(alert('attention', 'FLASHING', `Vaporisation partielle dans la vanne (${(out.beta * 100).toFixed(0)} % molaire).`));
    return result({ out }, { metrics: [M('dP', 'Perte de charge', dP, 'perteCharge'), M('Kv', 'Coefficient Kv (m³/h)', Kv, 'none'), M('beta', 'Fraction vapeur aval', out.beta, 'fraction')], alerts, visual: { T: [s.T, out.T], gas: out.beta } });
  },
};

