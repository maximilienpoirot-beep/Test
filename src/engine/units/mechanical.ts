/** Séparations mécaniques : décanteur liquide-liquide, hydrocyclone, filtre. */
import type { Params, StreamState } from '../schema';
import { clamp, sum } from '../numerics';
import type { Thermo } from '../thermo';
import { alert, G, M, N, numP, PIN, profile, result, S, strP, when, type DynamicModel, type UnitModel } from './base';

/** Classes granulométriques de Rosin-Rammler à fractions volumiques égales */
export const rosinRammler = (d63: number, n: number, k = 60) => Array.from({ length: k }, (_, i) => d63 * (-Math.log(1 - (i + 0.5) / k)) ** (1 / n));
/** Scinde un liquide en deux ; l'enthalpie du second ferme le bilan */
const split = (th: Thermo, s: StreamState, a: number[], Pa: number, Pb: number): [StreamState, StreamState] => { const x = th.streamTP(a, s.T, Pa, 'L'); return [x, th.streamPH(s.n.map((v, i) => Math.max(0, v - a[i])), s.H - x.H, Pb, s.T, 'L')]; };
const volOf = (th: Thermo, n: number[]) => sum(n.map((v, i) => (v * th.comps[i].M) / th.comps[i].rhoLiq));

export const decanter: UnitModel = {
  type: 'decanter_ll', label: 'Décanteur liquide-liquide', category: 'Séparation', description: 'Deux liquides immiscibles séparés par gravité',
  ports: [PIN, { id: 'leger', label: 'Phase légère', dir: 'out' }, { id: 'lourd', label: 'Phase lourde', dir: 'out' }],
  params: [N('D', 'Diamètre', 'longueur', 1.2, 0.05, 10), N('L', 'Longueur', 'longueur', 4, 0.1, 40), N('d32', 'Taille des gouttes (d63)', 'micron', 1.5e-4, 1e-6, 0.01), N('nRR', 'Étalement de Rosin-Rammler', 'none', 2.5, 0.5, 10), N('hi', 'Hauteur relative de l\'interface', 'fraction', 0.5, 0.15, 0.85), N('tc', 'Temps de coalescence', 'temps', 120, 1, 1e6)],
  assumptions: [
    'Immiscibilité totale : chaque composé va dans sa phase préférentielle (aqueuse ou organique), sans solubilité mutuelle ni équilibre L-L', 'Chute ou montée des gouttes selon Stokes, dans la phase continue la plus abondante en volume ; écoulement piston horizontal', 'Coalescence : le diamètre croît comme (1 + ts/tc)^1/3 pendant le séjour ts ; loi empirique, tc à caler sur un essai de décantation', 'Les gouttes non décantées partent avec la phase continue',
  ],
  solve: ({ in: s }, p, { th }) => {
    const org = s.n.map((v, i) => (th.comps[i].llPhase === 'organique' ? v : 0)), aq = s.n.map((v, i) => v - org[i]), Vo = volOf(th, org), Va = volOf(th, aq), D = numP(p, 'D', 1.2), L = numP(p, 'L', 4), hi = numP(p, 'hi', 0.5), alerts = [];
    if (Vo <= 0 || Va <= 0) { const o = th.streamPH(s.n, s.H, s.P, s.T, 'L'), z = th.empty(s.P); return result(Vo > 0 ? { leger: o, lourd: z } : { leger: z, lourd: o }, { alerts: [alert('info', 'MONOPHASIQUE', 'Une seule phase liquide : rien à décanter.')], visual: { T: [s.T], level: Vo > 0 ? 0.02 : 0.95, sep: 1 } }); }
    const ro = th.rhoL(org), ra = th.rhoL(aq), aqHeavy = ra >= ro, dr = Math.abs(ra - ro), contAq = Va >= Vo, cont = contAq ? aq : org, disp = contAq ? org : aq, mu = th.muL(cont, s.T), Qc = contAq ? Va : Vo;
    const y = D * (hi - 0.5), w = 2 * Math.sqrt(D * D / 4 - y * y), Ai = w * L, Vt = (Math.PI * D * D * L) / 4, low = clamp(0.5 + (Math.asin((2 * y) / D) + (2 * y / D) * Math.sqrt(1 - (2 * y / D) ** 2)) / Math.PI, 0, 1), contHeavy = contAq === aqHeavy, ts = (Vt * (contHeavy ? low : 1 - low)) / Qc;
    const grow = Math.cbrt(1 + ts / numP(p, 'tc', 120)), uc = Qc / Ai, cls = rosinRammler(numP(p, 'd32', 1.5e-4) * grow, numP(p, 'nRR', 2.5)), eta = sum(cls.map((d) => Math.min(1, (G * dr * d * d) / (18 * mu) / uc))) / cls.length, dc = Math.sqrt((18 * mu * uc) / (G * Math.max(dr, 1e-9)));
    const lost = disp.map((v) => v * (1 - eta)), dOut = disp.map((v, i) => v - lost[i]), cOut = cont.map((v, i) => v + lost[i]), heavy = contHeavy ? cOut : dOut, [lourd, leger] = split(th, s, heavy, s.P, s.P);
    if (dr < 20) alerts.push(alert('attention', 'DENSITES', `Écart de masse volumique de ${dr.toFixed(0)} kg/m³ seulement : décantation très lente.`));
    if (eta < 0.95) alerts.push(alert(eta < 0.8 ? 'critique' : 'attention', 'ENTRAINEMENT', `${(100 * (1 - eta)).toFixed(0)} % de la phase dispersée est entraînée : allongez le séjour ou favorisez la coalescence.`));
    if (s.beta > 0.001) alerts.push(alert('attention', 'GAZ', 'L\'alimentation contient du gaz, supposé recondensé : dégazez en amont.'));
    const xs = cls.map((d) => d), ys = cls.map((d) => Math.min(1, (d / dc) ** 2));
    return result({ leger, lourd }, {
      alerts, metrics: [M('eta', 'Phase dispersée récupérée', eta, 'fraction'), M('dc', 'Diamètre de coupure', dc, 'micron'), M('grow', 'Diamètre après coalescence', numP(p, 'd32', 1.5e-4) * grow, 'micron'), M('uc', 'Charge superficielle', uc, 'vitesse'), M('ts', 'Temps de séjour', ts, 'duree'), M('dr', 'Écart de masse volumique', dr, 'masseVol')],
      profiles: [profile('eta', 'Efficacité par taille de goutte', ['Diamètre', 'micron', xs], ['Récupération', 'fraction'], [{ name: 'Stokes', y: ys }])], visual: { T: [s.T], level: hi, sep: eta },
    });
  },
  rtd: ({ in: s }, p) => { const V = (Math.PI * numP(p, 'D', 1.2) ** 2 * numP(p, 'L', 4)) / 4; return { volumes: new Array<number>(8).fill(V / 8), Q: s.QL, bypass: 0, Vtotal: V }; },
};

/** Corrélations de Plitt, unités d'origine (cm, L/min, cP, g/cm³) */
export function plitt(Dc: number, Di: number, Do: number, Du: number, h: number, Q: number, phi: number, mu: number, rs: number, rl: number) {
  const c = 100, q = Q * 60000, [a, i, o, u, l] = [Dc * c, Di * c, Do * c, Du * c, h * c], g2 = u * u + o * o;
  const d50 = (50.5 * a ** 0.46 * i ** 0.6 * o ** 1.21 * (mu * 1000) ** 0.5 * Math.exp(0.063 * phi)) / (u ** 0.71 * l ** 0.38 * q ** 0.45 * Math.max(1e-6, (rs - rl) / 1000) ** 0.5) / 1e6;
  const dP = ((1.88 * q ** 1.78 * Math.exp(0.0055 * phi)) / (a ** 0.37 * i ** 0.94 * l ** 0.28 * g2 ** 0.87)) * 1000, Hd = dP / (G * (rl + (phi / 100) * (rs - rl)));
  const Sv = (1.9 * (u / o) ** 3.31 * l ** 0.54 * g2 ** 0.36 * Math.exp(0.0054 * phi)) / (Hd ** 0.24 * a ** 1.11), Rv = Sv / (1 + Sv), m = 1.94 * Math.exp(-1.58 * Rv) * ((a * a * l) / q) ** 0.15;
  return { d50, dP, Rv, m };
}
export const hydrocyclone: UnitModel = {
  type: 'hydrocyclone', label: 'Hydrocyclone', category: 'Séparation', description: 'Séparation solide-liquide par force centrifuge',
  ports: [PIN, { id: 'over', label: 'Surverse', dir: 'out' }, { id: 'under', label: 'Sousverse', dir: 'out' }],
  params: [N('nc', 'Cyclones en parallèle', 'none', 1, 1, 500), N('Dc', 'Diamètre du cyclone', 'petiteLongueur', 0.15, 0.01, 2), N('Di', 'Diamètre d\'entrée', 'petiteLongueur', 0.04, 0.002, 1), N('Do', 'Diamètre de surverse', 'petiteLongueur', 0.05, 0.002, 1), N('Du', 'Diamètre de sousverse', 'petiteLongueur', 0.025, 0.001, 1), N('h', 'Hauteur libre du vortex', 'longueur', 0.6, 0.02, 10), N('d63', 'Taille des particules (d63)', 'micron', 4e-5, 1e-7, 0.01), N('nRR', 'Étalement de Rosin-Rammler', 'none', 1.2, 0.3, 10)],
  assumptions: [
    'Corrélations de Plitt (1976) pour d50, perte de charge et partage des débits ; établies sur silice et eau, Dc de 32 à 152 mm, moins de 30 % de solides en volume', 'Courbe d\'efficacité E = Rf + (1 - Rf)·(1 - exp(-0,693·(d/d50)^m))', 'Granulométrie de Rosin-Rammler, 60 classes à fractions égales, une seule masse volumique de solide', 'Solides = composés de type « solide » ; les dissous suivent le liquide',
  ],
  solve: ({ in: s }, p, { th }) => {
    const sol = s.n.map((v, i) => (th.comps[i].kind === 'solide' ? v : 0)), liq = s.n.map((v, i) => v - sol[i]), Vs = volOf(th, sol), Q = s.QL, nc = Math.max(1, Math.round(numP(p, 'nc', 1))), rl = th.rhoL(liq), rs = Vs > 0 ? th.rhoL(sol) : 2650, mu = th.muL(liq, s.T), phi = (100 * Vs) / Q, Dc = numP(p, 'Dc', 0.15);
    const c = plitt(Dc, numP(p, 'Di', 0.04), numP(p, 'Do', 0.05), numP(p, 'Du', 0.025), numP(p, 'h', 0.6), Q / nc, phi, mu, rs, rl), cls = rosinRammler(numP(p, 'd63', 4e-5), numP(p, 'nRR', 1.2)), eff = (d: number, Rf: number) => Rf + (1 - Rf) * (1 - Math.exp(-0.693 * (d / c.d50) ** c.m));
    // Rf (liquide en sousverse) et débit de sousverse Rv sont liés par les solides récupérés
    let Rf = c.Rv, E = 0;
    for (let k = 0; k < 60; k++) { E = Vs > 0 ? sum(cls.map((d) => eff(d, Rf))) / cls.length : Rf; Rf = clamp((c.Rv * Q - E * Vs) / (Q - Vs), 0.001, 0.99); }
    const u = s.n.map((_, i) => E * sol[i] + Rf * liq[i]), P2 = Math.max(1e4, s.P - c.dP), [under, over] = split(th, s, u, P2, P2), cu = under.QL > 0 ? (E * Vs) / under.QL : 0, vi = Q / nc / ((Math.PI / 4) * numP(p, 'Di', 0.04) ** 2), alerts = [];
    if (cu > 0.45) alerts.push(alert('attention', 'CORDE', `Sousverse à ${(100 * cu).toFixed(0)} % de solides en volume : risque d'écoulement en corde. Agrandissez la pointe.`));
    if (c.dP > s.P - 101325) alerts.push(alert('critique', 'PRESSION', `Il faut ${(c.dP / 1e5).toFixed(2)} bar de perte de charge : la pression d'alimentation est insuffisante.`));
    if (phi > 30) alerts.push(alert('attention', 'CONCENTRATION', 'Plus de 30 % de solides en volume : corrélations hors domaine.'));
    if (Vs <= 0) alerts.push(alert('info', 'SANS_SOLIDE', 'Aucun composé de type « solide » dans l\'alimentation.'));
    const ds = Array.from({ length: 50 }, (_, i) => (i / 49) * Math.max(3 * c.d50, numP(p, 'd63', 4e-5)));
    return result({ over, under }, {
      alerts, metrics: [M('eta', 'Solides récupérés en sousverse', E, 'fraction'), M('d50', 'Diamètre de coupure corrigé d50c', c.d50, 'micron'), M('dP', 'Perte de charge', c.dP, 'pression'), M('Rf', 'Liquide en sousverse', Rf, 'fraction'), M('cu', 'Solides en sousverse (volume)', cu, 'fraction'), M('m', 'Netteté de coupure m', c.m, 'none'), M('vi', 'Vitesse d\'entrée', vi, 'vitesse')],
      profiles: [profile('E', 'Courbe d\'efficacité', ['Diamètre', 'micron', ds], ['Récupération en sousverse', 'fraction'], [{ name: 'Efficacité', y: ds.map((d) => eff(d, Rf)) }])], visual: { T: [s.T], sep: E, rpm: vi / (Math.PI * Dc) },
    });
  },
};

/** Filtration à pression constante : t/V = a·V + b, a = µαW/(2S²ΔP), b = µRs/(SΔP) */
export const filtrationLaw = (mu: number, alpha: number, W: number, S_: number, dP: number, Rs: number) => ({ a: (mu * alpha * W) / (2 * S_ * S_ * dP), b: (mu * Rs) / (S_ * dP) });
function filt(s: StreamState, p: Params, th: Thermo) {
  const sol = s.n.map((v, i) => (th.comps[i].kind === 'solide' ? v : 0)), liq = s.n.map((v, i) => v - sol[i]), ret = numP(p, 'ret', 0.999), ms = sum(sol.map((v, i) => v * th.comps[i].M)) * ret, ml = s.m - sum(sol.map((v, i) => v * th.comps[i].M)), S_ = numP(p, 'S', 20), dP = numP(p, 'dP', 3e5), al = numP(p, 'alpha', 1.67e11) * (dP / 1e5) ** numP(p, 'comp', 0.3), mu = th.muL(liq, s.T), rl = th.rhoL(liq), rs = ms > 0 ? th.rhoL(sol) : 2650;
  const hum = numP(p, 'hum', 0.4), keep = Math.min(0.95, (ms * hum) / (1 - hum) / (ml || 1)), cake = s.n.map((_, i) => ret * sol[i] + keep * liq[i]), Qf = (ml * (1 - keep)) / rl, W = Qf > 0 ? ms / Qf : 0, law = filtrationLaw(mu, al, W, S_, dP, numP(p, 'Rs', 5e10)), ec = ms > 0 ? W * (1 / rs + hum / (1 - hum) / rl) / S_ : 0;
  // ec : épaisseur de gâteau par m³ de filtrat ; la surface S compte les deux faces de chaque chambre
  return { cake, Qf, W, law, ec, Vmax: ec > 0 ? numP(p, 'e', 0.03) / 2 / ec : Infinity, ms, mu, dP, S_, al };
}
const filterDynamic: DynamicModel = {
  applies: ({ in: s }, p) => strP(p, 'mode', 'presse') === 'presse' && s.QL > 0,
  init: () => [0], atol: () => [1e-6], horizon: ({ in: s }, p, { th }) => { const f = filt(s, p, th), v = Math.min(f.Vmax, 10 * f.Qf * 3600); return 2.5 * (f.law.a * v * v + f.law.b * v); },
  deriv: (_t, [V], { in: s }, p, { th }) => { const f = filt(s, p, th), v = V % f.Vmax; return [1 / (2 * f.law.a * v + f.law.b)]; },
  output: (_t, [V], { in: s }, p, { th }) => {
    const f = filt(s, p, th), v = V % f.Vmax, q = 1 / (2 * f.law.a * v + f.law.b), k = f.Qf > 0 ? q / f.Qf : 0, fl = s.n.map((x, i) => Math.max(0, x - f.cake[i]) * k), filtrat = th.streamTP(fl, s.T, 101325, 'L'), e = f.ec * v;
    const alerts = k < 1 ? [alert('attention', 'COLMATAGE', `Débit instantané à ${(100 * k).toFixed(0)} % du débit moyen à traiter : le gâteau freine la filtration.`)] : [];
    // Le gâteau et la suspension en attente constituent l'accumulation
    return result({ filtrat, gateau: th.empty() }, { accM: s.m - filtrat.m, accH: s.H - filtrat.H, alerts, metrics: [M('q', 'Débit de filtrat', q, 'debitVol'), M('V', 'Filtrat du cycle en cours', v, 'volume'), M('e', 'Épaisseur de gâteau', e, 'petiteLongueur'), M('n', 'Débâtissages effectués', Math.floor(V / f.Vmax), 'none')], visual: { T: [s.T], cake: v / f.Vmax } });
  },
};
export const filter: UnitModel = {
  type: 'filter', label: 'Filtre', category: 'Séparation', description: 'Filtre-presse ou filtration tangentielle, résistance du gâteau',
  ports: [PIN, { id: 'filtrat', label: 'Filtrat', dir: 'out' }, { id: 'gateau', label: 'Gâteau ou rétentat', dir: 'out' }],
  params: [
    S('mode', 'Type de filtration', 'presse', [['presse', 'Filtre-presse (cycles)'], ['tangentiel', 'Tangentielle (continue)']]), N('S', 'Surface filtrante', 'surface', 20, 1e-3, 1e4), N('dP', 'Pression de filtration', 'pression', 3e5, 1000, 3e6), N('alpha', 'Résistance spécifique α à 1 bar', 'resGateau', 1.67e11, 1e7, 1e15), N('comp', 'Compressibilité du gâteau', 'none', 0.3, 0, 1.2), N('Rs', 'Résistance du support Rs', 'resSupport', 5e10, 0, 1e14), N('ret', 'Rétention des solides', 'fraction', 0.999, 0.1, 1),
    when(N('hum', 'Humidité du gâteau (masse)', 'fraction', 0.4, 0.02, 0.95), (p) => p.mode !== 'tangentiel'), when(N('e', 'Épaisseur des chambres', 'petiteLongueur', 0.03, 0.002, 0.2), (p) => p.mode !== 'tangentiel'), when(N('tn', 'Temps mort par cycle', 'duree', 1200, 0, 1e5), (p) => p.mode !== 'tangentiel'), when(N('wl', 'Dépôt limite', 'none', 0.02, 0, 10, 'kg/m², fixé par le cisaillement tangentiel'), (p) => p.mode === 'tangentiel'), when(N('FCV', 'Facteur de concentration visé', 'none', 5, 1.01, 100), (p) => p.mode === 'tangentiel'),
  ],
  assumptions: [
    'Loi de Darcy (cours et TP ENSIC) : t/V = µαW/(2S²ΔP)·V + µRs/(SΔP), pression constante, W = masse de solide sec par m³ de filtrat', 'Compressibilité : α = α(1 bar)·ΔP^s, ΔP en bar', 'Filtre-presse : les débits sont des moyennes sur le cycle filtration + temps mort ; surface S = toutes les faces filtrantes', 'Tangentielle : dépôt stationnaire imposé (kg/m²), sans modèle de couche limite ni de colmatage interne', 'En dynamique, débâtissage instantané dès que les chambres sont pleines',
  ],
  solve: ({ in: s }, p, { th }) => {
    const f = filt(s, p, th), alerts = [], { a, b } = f.law;
    if (s.P < f.dP) alerts.push(alert('info', 'PRESSION', 'La pression d\'alimentation est inférieure à ΔP : une pompe de gavage est supposée.'));
    if (strP(p, 'mode', 'presse') === 'tangentiel') {
      const J = f.dP / (f.mu * (numP(p, 'Rs', 5e10) + f.al * numP(p, 'wl', 0.02))), want = s.QL * (1 - 1 / numP(p, 'FCV', 5)), Qp = Math.min(J * f.S_, want), k = Qp / s.QL, ret = numP(p, 'ret', 0.999), perm = s.n.map((v, i) => v * k * (th.comps[i].kind === 'solide' ? 1 - ret : 1)), [filtrat, gateau] = split(th, s, perm, 101325, s.P);
      if (Qp < want * 0.999) alerts.push(alert('attention', 'SURFACE', `Surface insuffisante : concentration limitée à ${(s.QL / (s.QL - Qp)).toFixed(1)} fois.`));
      return result({ filtrat, gateau }, { alerts, metrics: [M('J', 'Flux de perméat (L/h/m²)', J * 3.6e6, 'none'), M('Qp', 'Débit de perméat', Qp, 'debitVol'), M('FCV', 'Facteur de concentration obtenu', s.QL / (s.QL - Qp), 'none'), M('part', 'Part de la résistance due au dépôt', (f.al * numP(p, 'wl', 0.02)) / (numP(p, 'Rs', 5e10) + f.al * numP(p, 'wl', 0.02)), 'fraction')], visual: { T: [s.T], cake: 0.12, sep: ret } });
    }
    const [gateau, filtrat] = split(th, s, f.cake, 101325, 101325), tn = numP(p, 'tn', 1200), Q = f.Qf;
    // Cycle t : a·(Q·t)² + b·Q·t + tn = t ; pas de solution si le débit dépasse la capacité maximale
    const A2 = a * Q * Q, B2 = b * Q - 1, disc = B2 * B2 - 4 * A2 * tn, ok = B2 < 0 && disc >= 0, tc = ok ? (A2 * tn > 0 ? (2 * tn) / (-B2 + Math.sqrt(disc)) : -tn / B2) : Math.sqrt(tn / (a || 1e-30)), V = ok ? Q * tc : Math.sqrt(tn / (a || 1e-30)), Vc = Math.min(V, f.Vmax), full = V / f.Vmax, Qm = Vc / (a * Vc * Vc + b * Vc + tn);
    if (!ok || full > 1) alerts.push(alert('critique', 'CAPACITE', `Capacité dépassée : ce filtre traite au plus ${(Qm * 60000).toFixed(1)} L/min de filtrat pour ${(Q * 60000).toFixed(1)} demandés${full > 1 ? ' (chambres pleines avant la fin du cycle)' : ''}.`));
    if (f.ms <= 0) alerts.push(alert('info', 'SANS_SOLIDE', 'Aucun composé de type « solide » : pas de gâteau.'));
    const vs = Array.from({ length: 41 }, (_, i) => (i / 40) * V);
    return result({ filtrat, gateau }, {
      alerts, metrics: [M('tf', 'Durée de filtration', a * V * V + b * V, 'duree'), M('tc', 'Durée du cycle', a * V * V + b * V + tn, 'duree'), M('V', 'Filtrat par cycle', V, 'volume'), M('e', 'Épaisseur du gâteau', f.ec * V, 'petiteLongueur'), M('full', 'Remplissage des chambres', full, 'fraction'), M('Qmax', 'Capacité moyenne du filtre', Qm, 'debitVol'), M('al', 'Résistance spécifique α', f.al, 'resGateau'), M('W', 'Solide sec par m³ de filtrat', f.W, 'masseVol')],
      profiles: [profile('tV', 'Droite de filtration t/V', ['Filtrat V', 'volume', vs], ['t/V (s/m³)', 'none'], [{ name: 't/V', y: vs.map((v) => a * v + b) }]), profile('Vt', 'Volume filtré', ['Temps', 'duree', vs.map((v) => a * v * v + b * v)], ['Filtrat', 'volume'], [{ name: 'V', y: vs }])],
      visual: { T: [s.T], cake: Math.min(1, full), sep: numP(p, 'ret', 0.999) },
    });
  },
  dynamic: filterDynamic,
};
