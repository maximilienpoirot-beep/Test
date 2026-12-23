/** Colonne à plateaux : bilans par constituant (Wang-Henke), débordement molaire constant, efficacité de Murphree, hydraulique de Fair. */
import { solveTridiagonal, sum } from '../numerics';
import { R, type Thermo } from '../thermo';
import { alert, G, M, N, numP, PIN, profile, result, type UnitModel } from './base';

/** Vitesse d'engorgement de Fair (m/s, rapportée à l'aire nette), cours ENSIC « plateaux et garnissages » */
export const fairFlooding = (FLG: number, TS: number, rhoL: number, rhoG: number, sigma = 0.02) =>
  (0.0105 + 8.127e-4 * (1000 * TS) ** 0.755 * Math.exp(-1.463 * FLG ** 0.842)) * Math.sqrt((rhoL - rhoG) / rhoG) * (sigma / 0.02) ** 0.2;

/** Point de bulle hors incondensables : ceux-ci ne gouvernent pas la température d'un plateau */
function trayT(th: Thermo, x: number[], P: number): number {
  const y = x.map((v, i) => (th.comps[i].kind === 'gaz' ? 0 : Math.max(0, v)));
  return th.bubbleT(sum(y) > 0 ? y : x, P);
}

export const distillationTrays: UnitModel = {
  type: 'distillation_trays', label: 'Colonne à plateaux', category: 'Séparation', description: 'Distillation multiconstituant avec condenseur total et rebouilleur',
  ports: [PIN, { id: 'dist', label: 'Distillat', dir: 'out' }, { id: 'res', label: 'Résidu', dir: 'out' }],
  params: [
    N('N', 'Nombre de plateaux réels', 'none', 16, 2, 80), N('feed', 'Plateau d\'alimentation (depuis le haut)', 'none', 8, 1, 80), N('R', 'Taux de reflux L/D', 'none', 2, 0.01, 200), N('dF', 'Distillat / alimentation (molaire)', 'fraction', 0.5, 0.001, 0.999),
    N('P', 'Pression', 'pression', 101325, 500, 3e6), N('EM', 'Efficacité de Murphree', 'fraction', 0.7, 0.05, 1), N('D', 'Diamètre', 'longueur', 1.2, 0.05, 15), N('TS', 'Espacement des plateaux', 'longueur', 0.5, 0.1, 1.2),
    N('Ad', 'Section des déversoirs', 'fraction', 0.1, 0.03, 0.3), N('Ah', 'Aire perforée / aire active', 'fraction', 0.1, 0.03, 0.25), N('hw', 'Hauteur du barrage', 'petiteLongueur', 0.05, 0.005, 0.2),
  ],
  assumptions: [
    'Débits molaires liquide et vapeur constants par section : pas de bilan enthalpique plateau par plateau ; puissances déduites des courants (le rebouilleur ferme le bilan)',
    'Bilans par constituant tridiagonaux et températures de bulle (Wang et Henke) ; solution idéale, donc aucun azéotrope',
    'Efficacité de Murphree vapeur identique pour tous les constituants et tous les plateaux ; rebouilleur = un étage théorique, condenseur total',
    'Engorgement : Fair, C = 0,0105 + 8,127·10⁻⁴·TS^0,755·exp(-1,463·F_LG^0,842), tension superficielle 20 mN/m. Domaine conseillé : 60 à 80 % de l\'engorgement',
    'Pleurage si le nombre de Froude modifié aux trous est inférieur à 0,68 (± 0,12). Pression uniforme pour l\'équilibre',
    'L\'engorgement et le pleurage sont signalés, mais ne dégradent pas l\'efficacité calculée',
  ],
  solve: ({ in: s }, p, { th }) => {
    const nt = Math.max(2, Math.round(numP(p, 'N', 16))), nf = Math.min(nt, Math.max(1, Math.round(numP(p, 'feed', 8)))), P = numP(p, 'P', 101325), Rr = numP(p, 'R', 2), EM = numP(p, 'EM', 0.7), nc = th.n, F = sum(s.n), D = numP(p, 'dF', 0.5) * F, B = F - D;
    const f = th.streamPH(s.n, s.H, P, s.T), FL = sum(f.nL), FV = F - FL, L = Rr * D, V = (Rr + 1) * D, L2 = L + FL, V2 = V - FV, ns = nt + 2, alerts = [];
    if (V2 <= 0.02 * V) throw new Error('le reflux est trop faible pour cette alimentation gazeuse : aucune vapeur sous l\'alimentation');
    // Étage 0 = condenseur, 1..nt = plateaux, nt+1 = rebouilleur. La vapeur d'alimentation rejoint le plateau du dessus.
    const Lj = (j: number) => (j < nf ? L : L2), Vj = (j: number) => (j >= nf ? V2 : V);
    const Tb = trayT(th, s.n, P), T = Array.from({ length: ns }, (_, j) => Tb + 8 * (j / (ns - 1) - 0.5)), x: number[][] = Array.from({ length: ns }, () => s.n.map((v) => v / F));
    let Ke: number[][] = T.map((t) => th.K(t, P)), err = 1, it = 0;
    Ke[0] = th.zeros().map(() => 1);
    for (; it < 600 && err > 1e-9; it++) {
      const cols: number[][] = [];
      for (let i = 0; i < nc; i++) {
        const a = new Array<number>(ns).fill(0), b = a.slice(), c = a.slice(), d = a.slice();
        for (let j = 0; j < ns; j++) {
          a[j] = j ? Lj(j - 1) : 0; c[j] = j < ns - 1 ? Vj(j + 1) * Ke[j + 1][i] : 0;
          b[j] = j === 0 ? -(L + D) : j === ns - 1 ? -(B + V2 * Ke[j][i]) : -(Lj(j) + Vj(j) * Ke[j][i]);
          if (j === nf) d[j] -= f.nL[i];
          if (j === nf - 1) d[j] -= f.nV[i];
        }
        cols.push(solveTridiagonal(a, b, c, d));
      }
      err = 0;
      for (let j = 0; j < ns; j++) {
        const v = cols.map((c) => Math.max(0, c[j])), t = sum(v) || 1;
        x[j] = v.map((q) => q / t);
        const Tn = trayT(th, x[j], P), dT = Math.max(-15, Math.min(15, Tn - T[j]));
        err = Math.max(err, Math.abs(Tn - T[j]) / 100); T[j] += 0.8 * dT;
      }
      // Volatilités effectives : y_j = E·K·x_j + (1 - E)·y_{j+1}
      let y = x[ns - 1].map((v, i) => v * th.K(T[ns - 1], P)[i]);
      const nk = Ke.map((k) => k.slice()); nk[ns - 1] = th.K(T[ns - 1], P);
      for (let j = nt; j >= 1; j--) { const K = th.K(T[j], P); y = y.map((yi, i) => EM * K[i] * x[j][i] + (1 - EM) * yi); nk[j] = y.map((yi, i) => (x[j][i] > 1e-200 ? yi / x[j][i] : K[i])); }
      Ke = nk;
    }
    if (err > 1e-6) alerts.push(alert('critique', 'COLONNE_NC', `La colonne n'a pas convergé après ${it} itérations (écart ${(err * 100).toExponential(1)} K).`));
    const ds = x[0].map((v, i) => Math.min(s.n[i], v * D)), bs = s.n.map((v, i) => v - ds[i]), dist = th.streamTP(ds, T[0], P, 'L'), res = th.streamTP(bs, T[ns - 1], P, 'L');
    const y1 = x[0].map((v) => v * V), Qc = th.HL(y1, T[0]) - th.HV(y1, T[1]), Q = dist.H + res.H - s.H, Qb = Q - Qc;
    // Hydraulique plateau par plateau
    const A = (Math.PI * numP(p, 'D', 1.2) ** 2) / 4, Ad = numP(p, 'Ad', 0.1), An = A * (1 - Ad), Aa = A * (1 - 2 * Ad), Ah = Aa * numP(p, 'Ah', 0.1), lw = 0.73 * numP(p, 'D', 1.2), fl: number[] = [];
    let flood = 0, fr = Infinity, dP = 0;
    for (let j = 1; j <= nt; j++) {
      const yj = x[j].map((v, i) => v * Ke[j][i]), MV = th.molarMass(yj), ML = th.molarMass(x[j]), rG = (P * MV) / (R * T[j]), rL = th.rhoL(x[j]), QG = (Vj(j) * MV) / rG, QL = (Lj(j) * ML) / rL;
      const FLG = ((Lj(j) * ML) / (Vj(j) * MV)) * Math.sqrt(rG / rL), r = QG / An / fairFlooding(FLG, numP(p, 'TS', 0.5), rL, rG), hcl = numP(p, 'hw', 0.05) + 0.664 * (QL / lw) ** (2 / 3), uh = QG / Ah;
      fl.push(r); flood = Math.max(flood, r); fr = Math.min(fr, uh * Math.sqrt(rG / ((rL - rG) * G * hcl))); dP += rL * G * hcl + (rG * uh * uh) / (2 * 0.73 ** 2);
    }
    if (flood > 1) alerts.push(alert('critique', 'ENGORGEMENT', `Engorgement à ${(100 * flood).toFixed(0)} % de la limite de Fair : la colonne ne peut pas fonctionner. Augmentez le diamètre ou réduisez le reflux.`));
    else if (flood > 0.85) alerts.push(alert('attention', 'ENGORGEMENT', `Colonne à ${(100 * flood).toFixed(0)} % de l'engorgement : marge insuffisante (60 à 80 % conseillés).`));
    if (fr < 0.68) alerts.push(alert(fr < 0.56 ? 'attention' : 'info', 'PLEURAGE', `Risque de pleurage : nombre de Froude aux trous ${fr.toFixed(2)}, sous le seuil de 0,68.`));
    if (dP > 0.2 * P) alerts.push(alert('attention', 'PERTE_CHARGE', 'La perte de charge dépasse 20 % de la pression : l\'hypothèse de pression uniforme est mauvaise.'));
    if (s.n.some((v, i) => v > 1e-6 * F && th.comps[i].kind === 'gaz')) alerts.push(alert('attention', 'INCONDENSABLES', 'Gaz permanents dans l\'alimentation : un condenseur total ne peut pas les liquéfier.'));
    // Clés : les deux constituants volatils majoritaires
    const key = s.n.map((v, i) => ({ v, i })).filter((q) => q.v > 0 && th.comps[q.i].kind === 'condensable').sort((a, b) => b.v - a.v).slice(0, 2).map((q) => q.i), Km = th.K(Tb, P);
    if (key.length === 2 && Km[key[0]] < Km[key[1]]) key.reverse();
    const [lk, hk] = key, al = key.length === 2 ? Km[lk] / Km[hk] : 0, nm = al > 1 && ds[hk] > 0 && bs[lk] > 0 ? Math.log(((ds[lk] / ds[hk]) * bs[hk]) / bs[lk]) / Math.log(al) : 0, mu = th.muL(s.n, Tb) * 1000, stages = Array.from({ length: ns }, (_, j) => j);
    const comps = s.n.map((v, i) => ({ v, i })).filter((q) => q.v > 1e-9 * F).sort((a, b) => b.v - a.v).slice(0, 6).map((q) => q.i);
    return result({ dist, res }, {
      Q, alerts,
      metrics: [
        ...(key.length === 2 ? [M('xD', `Pureté du distillat (${th.comps[lk].name})`, ds[lk] / D, 'fraction'), M('xB', `Pureté du résidu (${th.comps[hk].name})`, bs[hk] / B, 'fraction'), M('rec', `Récupération en tête (${th.comps[lk].name})`, ds[lk] / s.n[lk], 'fraction')] : []),
        M('flood', 'Taux d\'engorgement (Fair)', flood, 'fraction'), M('Fr', 'Froude aux trous (pleurage < 0,68)', fr, 'none'), M('Qb', 'Puissance du rebouilleur', Qb, 'puissance'), M('Qc', 'Puissance du condenseur', Qc, 'puissance'), M('Ttop', 'Température de tête', T[1], 'temperature'), M('Tbot', 'Température de pied', T[ns - 1], 'temperature'),
        M('dP', 'Perte de charge estimée', dP, 'perteCharge'), ...(al > 1 ? [M('alpha', 'Volatilité relative des clés', al, 'none'), M('Nmin', 'Étages minimaux (Fenske)', nm, 'none'), M('EOC', 'Efficacité globale estimée (O\'Connell)', 0.492 * (al * mu) ** -0.245, 'fraction')] : []),
      ],
      profiles: [
        profile('T', 'Température par étage', ['Étage (0 = condenseur)', 'none', stages], ['Température', 'temperature'], [{ name: 'T', y: T.slice() }]), profile('x', 'Composition du liquide', ['Étage (0 = condenseur)', 'none', stages], ['Fraction molaire', 'fraction'], comps.map((i) => ({ name: th.comps[i].name, y: x.map((v) => v[i]) }))),
        profile('fl', 'Taux d\'engorgement par plateau', ['Plateau', 'none', fl.map((_, j) => j + 1)], ['Engorgement', 'fraction'], [{ name: 'Fair', y: fl }]),
      ],
      visual: { T: T.slice(1, nt + 1), flood, level: 0.5 },
    });
  },
};
