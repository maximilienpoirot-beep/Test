/** Colonne garnie gaz-liquide : Kremser par constituant, HET, maldistribution, engorgement GPDC. */
import { sum } from '../numerics';
import { alert, G, M, N, numP, profile, result, S, strP, type UnitModel } from './base';

/** Facteur de garnissage Fp (1/m), valeurs du cours ENSIC « plateaux et garnissages » */
export const PACKINGS: Record<string, [string, number]> = {
  raschig25: ['Raschig céramique 25 mm', 587], raschig50: ['Raschig céramique 50 mm', 213], pall25: ['Pall métal 25 mm', 183], pall50: ['Pall métal 50 mm', 89], intalox25: ['Intalox céramique 25 mm', 302], intalox50: ['Intalox céramique 50 mm', 131], m125: ['Structuré 125Y', 33], m250: ['Structuré 250Y', 66], m500: ['Structuré 500Y', 112],
};
/** Ordonnée d'engorgement de la corrélation généralisée (GPDC) */
export const gpdcFlooding = (FLG: number) => Math.exp(0.01117 - 4.012 * FLG ** 0.25);

export const packedColumn: UnitModel = {
  type: 'packed_column', label: 'Colonne garnie', category: 'Séparation', description: 'Absorption ou désorption à contre-courant',
  ports: [{ id: 'gin', label: 'Gaz entrant', dir: 'in', required: true }, { id: 'lin', label: 'Liquide entrant', dir: 'in', required: true }, { id: 'gout', label: 'Gaz sortant', dir: 'out' }, { id: 'lout', label: 'Liquide sortant', dir: 'out' }],
  params: [
    N('D', 'Diamètre', 'longueur', 1, 0.02, 15), N('Z', 'Hauteur de garnissage', 'longueur', 6, 0.1, 60), S('pack', 'Garnissage', 'pall25', Object.entries(PACKINGS).map(([k, v]) => [k, v[0]])), N('HET', 'HET (hauteur équivalente à un étage)', 'longueur', 0.5, 0.05, 5),
    N('mal', 'Défaut de distribution initiale', 'fraction', 0.05, 0, 1), N('nr', 'Redistributeurs intermédiaires', 'none', 1, 0, 10),
  ],
  assumptions: [
    'Kremser par constituant, débits liquide et gaz supposés constants : valable pour des solutés dilués', 'Équilibre évalué à la moyenne des températures du liquide ; le gaz sort à la température du liquide entrant, le liquide sortant ferme le bilan d\'enthalpie',
    'HET effective = HET·(1 + 2·défaut + 0,05·max(0, Zlit/D - 6)) : loi empirique, qui traduit la dérive du liquide vers la paroi entre deux redistributeurs', 'Engorgement : corrélation généralisée du cours ENSIC, Y = exp(0,01117 - 4,012·F_LG^0,25) ; point de charge vers 65 %', 'Perte de charge : valeur de Kister et Gill à l\'engorgement (42,7·Fp^0,7 Pa/m) multipliée par le carré du taux d\'engorgement',
  ],
  solve: ({ gin: g, lin: l }, p, { th }) => {
    if (g.m <= 0 || l.m <= 0) return result({ gout: g, lout: l }, { alerts: [alert('attention', 'ARRET_PARTIEL', 'Une des deux phases ne circule pas : aucun transfert.')] });
    const nc = th.n, D = numP(p, 'D', 1), Z = numP(p, 'Z', 6), A = (Math.PI * D * D) / 4, bed = Z / (Math.round(numP(p, 'nr', 1)) + 1), het = numP(p, 'HET', 0.5) * (1 + 2 * numP(p, 'mal', 0.05) + 0.05 * Math.max(0, bed / D - 6)), Ns = Z / het, P = g.P, Lm = sum(l.n), Gm = sum(g.n), alerts = [];
    const phi = (a: number, n: number) => (a <= 0 ? 0 : Math.abs(a - 1) < 1e-9 ? n / (n + 1) : a > 1 ? (1 - a ** -n) / (1 - a ** -(n + 1)) : (a ** (n + 1) - a) / (a ** (n + 1) - 1));
    const at = (Tm: number) => { const K = th.K(Tm, P), ab = th.zeros(), Ai = th.zeros(); for (let i = 0; i < nc; i++) { const a = K[i] > 0 ? Lm / (K[i] * Gm) : Infinity; Ai[i] = a; ab[i] = Number.isFinite(a) && a < 1e12 ? Math.max(-l.n[i], Math.min(g.n[i], phi(a, Ns) * (g.n[i] - l.n[i] / a))) : g.n[i]; } return { ab, Ai }; };
    const flows = (Tm: number) => { const { ab, Ai } = at(Tm), go = g.n.map((v, i) => v - ab[i]), lo = l.n.map((v, i) => v + ab[i]), gout = th.build(l.T, P, go, th.zeros(), go.slice()); return { gout, lout: th.streamPH(lo, g.H + l.H - gout.H, l.P < P ? P : l.P, l.T, 'L'), ab, Ai }; };
    let Tm = l.T, o = flows(Tm);
    for (let k = 0; k < 60; k++) { const n = 0.5 * (l.T + o.lout.T), d = n - Tm; Tm += 0.6 * d; o = flows(Tm); if (Math.abs(d) < 1e-10) break; }
    const Fp = (PACKINGS[strP(p, 'pack', 'pall25')] ?? PACKINGS.pall25)[1], rL = th.rhoL(l.n), rG = g.m / g.QV, u = g.QV / A, FLG = (l.m / g.m) * Math.sqrt(rG / rL), Y = ((u * u * Fp) / G) * (rG / rL) * (th.muL(l.n, l.T) / 1e-3) ** 0.2, flood = Math.sqrt(Y / gpdcFlooding(FLG)), dP = 42.7 * Fp ** 0.7 * flood * flood * Z;
    if (flood > 1) alerts.push(alert('critique', 'ENGORGEMENT', `Colonne engorgée : ${(100 * flood).toFixed(0)} % de la vitesse limite. Augmentez le diamètre ou choisissez un garnissage plus ouvert.`));
    else if (flood > 0.8) alerts.push(alert('attention', 'ENGORGEMENT', `Colonne à ${(100 * flood).toFixed(0)} % de l'engorgement : au-delà du point de charge.`));
    if (bed / D > 10) alerts.push(alert('attention', 'MALDISTRIBUTION', `Lits de ${bed.toFixed(1)} m, soit ${(bed / D).toFixed(0)} diamètres : ajoutez un redistributeur.`));
    if (g.beta < 1) alerts.push(alert('info', 'GOUTTES', 'Le gaz entrant contient du liquide.'));
    // Soluté suivi : le plus transféré en proportion, hors solvant
    const frac = o.ab.map((v, i) => (g.n[i] > 1e-9 * Gm && l.n[i] < 0.5 * Lm ? v / g.n[i] : -1)), ds = o.ab.map((v, i) => (l.n[i] > 0 && l.n[i] < 0.5 * Lm ? -v / l.n[i] : -1)), strip = Math.max(...ds) > Math.max(...frac), list = strip ? ds : frac, k = list.indexOf(Math.max(...list)), ok = list[k] > 0;
    const zs = Array.from({ length: 41 }, (_, i) => i / 40), yp = zs.map((q) => { const a = o.Ai[k], n = Ns * q; if (!ok || !Number.isFinite(a) || a > 1e6) return (g.n[k] / Gm) * (1 - Math.min(1, n)); const y0 = g.n[k] / Gm, ye = l.n[k] / Lm / (a * Gm / Lm); const r = Math.abs(a - 1) < 1e-9 ? n / (Ns + 1) : a > 1 ? (1 - a ** -n) / (1 - a ** -(Ns + 1)) : (a ** (Ns + 1) - a ** (Ns + 1 - n)) / (a ** (Ns + 1) - 1); return y0 - (y0 - ye) * r; });
    return result({ gout: o.gout, lout: o.lout }, {
      alerts, metrics: [
        ...(ok ? [M('eta', `${strip ? 'Désorption' : 'Absorption'} (${th.comps[k].name})`, list[k], 'fraction'), M('Aabs', 'Facteur d\'absorption A = L/(K·G)', Math.min(1e6, o.Ai[k]), 'none')] : []), M('flood', 'Taux d\'engorgement (GPDC)', flood, 'fraction'), M('NET', 'Étages théoriques', Ns, 'none'), M('het', 'HET effective', het, 'longueur'), M('u', 'Vitesse du gaz', u, 'vitesse'), M('FLG', 'Paramètre d\'écoulement F_LG', FLG, 'none'), M('dP', 'Perte de charge', dP, 'perteCharge'), M('T', 'Température du liquide sortant', o.lout.T, 'temperature'),
      ],
      profiles: ok ? [profile('y', `Teneur du gaz en ${th.comps[k].name.toLowerCase()}`, ['Hauteur depuis le bas', 'longueur', zs.map((q) => q * Z)], ['Fraction molaire', 'fraction'], [{ name: 'Gaz', y: yp }])] : [],
      visual: { T: [l.T, o.lout.T], flood, level: 0.4, sep: ok ? list[k] : 0 },
    });
  },
};
