/** Évaporateur multiple effet à courants parallèles : chaque buée chauffe l'effet suivant. */
import { sum } from '../numerics';
import { alert, M, N, numP, PIN, profile, result, type UnitModel } from './base';

export const evaporator: UnitModel = {
  type: 'evaporator_multi_effect', label: 'Évaporateur multiple effet', category: 'Séparation', description: 'Concentration d\'une solution, buées réutilisées',
  ports: [{ ...PIN, label: 'Solution diluée' }, { id: 'vapc', label: 'Vapeur de chauffe', dir: 'in', required: true }, { id: 'conc', label: 'Concentrat', dir: 'out' }, { id: 'buee', label: 'Buée finale', dir: 'out' }, { id: 'cond', label: 'Condensats', dir: 'out' }],
  params: [N('N', 'Nombre d\'effets', 'none', 3, 1, 6), N('Pn', 'Pression du dernier effet', 'pression', 2e4, 1000, 1e6), N('bpe', 'Élévation ébullioscopique par effet', 'dT', 2, 0, 30), N('U1', 'U du premier effet', 'U', 2000, 50, 10000), N('uDec', 'Baisse de U par effet', 'fraction', 0.2, 0, 0.8)],
  assumptions: [
    'Le débit de vapeur de chauffe est une donnée : la concentration atteinte est un résultat. Les surfaces affichées sont celles qu\'il faudrait installer', 'Circulation à courants parallèles ; températures de saturation réparties régulièrement entre la vapeur de chauffe et le dernier effet', 'Vapeur de chauffe et buées entièrement condensées ; condensats sortis à saturation, sans détente récupérée', 'Élévation ébullioscopique constante, ajoutée à l\'effet idéal de Raoult ; aucun entraînement de soluté, pas de pertes thermiques',
  ],
  solve: ({ in: s, vapc: v }, p, { th }) => {
    const k = Math.max(1, Math.round(numP(p, 'N', 3))), nc = th.n, alerts = [], Pn = numP(p, 'Pn', 2e4), solid = (i: number) => th.comps[i].kind === 'lourd' || th.comps[i].kind === 'solide', dry = (n: number[]) => { let a = 0, m = 0; for (let i = 0; i < nc; i++) { const q = n[i] * th.comps[i].M; m += q; if (solid(i)) a += q; } return m > 0 ? a / m : 0; };
    if (v.m <= 0 || s.m <= 0) return result({ conc: s, buee: th.empty(Pn), cond: v }, { alerts: [alert('attention', 'ARRET_PARTIEL', 'Solution ou vapeur de chauffe absente : aucune évaporation.')] });
    const Ts = th.bubbleT(v.n, v.P), Tn = th.bubbleT(v.n, Pn), cond = th.zeros(), Tl: number[] = [], Tc: number[] = [], xs = [dry(s.n)], area: number[] = [];
    if (Tn + numP(p, 'bpe', 2) * k >= Ts) alerts.push(alert('critique', 'ECART_THERMIQUE', 'L\'écart entre vapeur de chauffe et dernier effet ne couvre pas les élévations ébullioscopiques : évaporation impossible.'));
    let steam = v, hs = v.H, cur = s, Hc = 0, evap = 0;
    for (let e = 1; e <= k; e++) {
      const Tcond = e === 1 ? Ts : Ts - ((e - 1) * (Ts - Tn)) / k, c = th.HL(steam.n, Tcond), Q = hs - c;
      steam.n.forEach((q, i) => { cond[i] += q; }); Hc += c; Tc.push(Tcond);
      const Tsat = Ts - (e * (Ts - Tn)) / k, Pe = th.bubbleP(v.n, Tsat + numP(p, 'bpe', 2)), f = th.streamPH(cur.n, cur.H + Q, Pe, Tsat);
      const vap = th.build(f.T, th.bubbleP(v.n, Tsat), f.nV, th.zeros(), f.nV.slice()); let Hl = f.H - vap.H;
      if (sum(f.nL) <= 0) { alerts.push(alert('critique', 'SEC', `Évaporation à sec dans l'effet ${e} : réduisez la vapeur de chauffe.`)); Hl = 0; }
      area.push(Math.max(0, Q) / (numP(p, 'U1', 2000) * (1 - numP(p, 'uDec', 0.2)) ** (e - 1) * Math.max(0.5, Tcond - f.T)));
      evap += vap.m; cur = th.build(f.T, Pe, f.nL, f.nL.slice(), th.zeros(), Hl); steam = vap; hs = vap.H; Tl.push(f.T); xs.push(dry(f.nL));
    }
    const condS = th.streamPH(cond, Hc, v.P, Ts, 'L'), conc = th.streamPH(cur.n, cur.H, Pn, cur.T, 'L');
    if (evap < 1e-6 * s.m) alerts.push(alert('attention', 'PRECHAUFFE', 'La vapeur ne suffit qu\'à réchauffer la solution : aucune évaporation.'));
    if (Math.max(...area) > 3 * Math.min(...area.map((a) => a || Infinity))) alerts.push(alert('info', 'SURFACES', 'Surfaces très différentes d\'un effet à l\'autre : la répartition régulière des températures n\'est pas optimale.'));
    const ax: [string, 'none', number[]] = ['Effet', 'none', Tl.map((_, i) => i + 1)];
    return result({ conc, buee: steam, cond: condS }, {
      alerts, metrics: [M('xs', 'Matière sèche du concentrat', xs[k], 'fraction'), M('ev', 'Eau évaporée', evap, 'debitMasse'), M('eco', 'Économie (évaporé / vapeur)', evap / v.m, 'none'), M('cs', 'Vapeur par kg évaporé', evap > 0 ? v.m / evap : 0, 'none'), M('A', 'Surface totale nécessaire', sum(area), 'surface'), M('Q1', 'Puissance du premier effet', v.H - th.HL(v.n, Ts), 'puissance'), M('T', 'Température du dernier effet', Tl[k - 1], 'temperature')],
      profiles: k > 1 ? [profile('T', 'Température par effet', ax, ['Température', 'temperature'], [{ name: 'Vapeur de chauffe (côté chaud)', y: Tc }, { name: 'Solution (côté froid)', y: Tl }]), profile('x', 'Matière sèche', ['Effet', 'none', xs.map((_, i) => i)], ['Matière sèche', 'fraction'], [{ name: 'Solution', y: xs }]), profile('A', 'Surface nécessaire', ax, ['Surface', 'surface'], [{ name: 'Surface', y: area }])] : [],
      visual: { T: Tl, T2: Tc, level: 0.45, gas: Math.min(1, (evap / s.m) * 1.2) },
    });
  },
};
