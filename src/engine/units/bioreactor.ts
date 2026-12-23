/** Bioréacteur continu aéré : croissance de Monod limitée par le transfert d'oxygène. */
import { clamp, steadyState, sum } from '../numerics';
import { R } from '../thermo';
import { activeReactions, alert, M, N, numP, result, RX, S, strP, when, type UnitModel } from './base';

const NP = 5;
export const bioreactor: UnitModel = {
  type: 'bioreactor', label: 'Bioréacteur aéré', category: 'Réaction', description: 'Culture continue avec transfert d\'oxygène gaz-liquide',
  ports: [{ id: 'liq', label: 'Milieu', dir: 'in', required: true }, { id: 'gaz', label: 'Air', dir: 'in' }, { id: 'out', label: 'Moût', dir: 'out' }, { id: 'event', label: 'Évent', dir: 'out' }],
  params: [
    N('V', 'Volume de liquide', 'volume', 10, 1e-4, 1e3), N('Tset', 'Température régulée', 'temperature', 310.15, 273.15, 370), N('rpm', 'Agitation (tr/s)', 'none', 2.5, 0, 30),
    S('kMode', 'Transfert kLa', 'calcule', [['calcule', 'Calculé (van \'t Riet)'], ['impose', 'Imposé']]), when(N('kLa', 'kLa imposé', 'taux', 0.05, 0, 2), (p) => p.kMode === 'impose'), RX,
  ],
  assumptions: [
    'Liquide et gaz parfaitement agités, température régulée : la puissance de refroidissement est déduite du bilan d\'énergie',
    'kLa = 0,026·(Pg/V)^0,4·us^0,5 (van \'t Riet, milieu coalescent, V de 2 L à 2600 L, 500 à 10 000 W/m³) ; extrapolé au-delà',
    'Puissance Pg = 0,5·Np·ρ·N³·d⁵ avec Np = 5 et d = D/3 (turbine Rushton) ; le facteur 0,5 tient compte de l\'aération',
    'Résistance au transfert côté liquide seulement ; kLa identique pour tous les gaz ; évaporation de l\'eau et du milieu négligée',
    'La vitesse de croissance est réduite quand un réactif absent de la loi de Monod (azote) s\'épuise ; pas de maintenance ni de mortalité',
  ],
  solve: ({ liq, gaz }, p, ctx) => {
    const { th } = ctx, V = numP(p, 'V', 10), T = numP(p, 'Tset', 310.15), P = liq.m > 0 ? liq.P : gaz.P, rx = activeReactions(p, ctx).filter((r) => r.spec.phase === 'L'), nc = th.n, isG = th.comps.map((c) => c.kind === 'gaz');
    const D = Math.cbrt((4 * V) / Math.PI), Nr = numP(p, 'rpm', 2.5), W = 0.5 * NP * th.rhoL(liq.n) * Nr ** 3 * (D / 3) ** 5, us = ((sum(gaz.n) * R * T) / P) / ((Math.PI * D * D) / 4);
    const kLa = strP(p, 'kMode', 'calcule') === 'impose' ? numP(p, 'kLa', 0.05) : us > 0 && W > 0 ? 0.026 * (W / V) ** 0.4 * Math.sqrt(us) : 0;
    const Hk = th.comps.map((_, i) => (isG[i] ? th.henry(i, T) : 0)), inL = th.zeros(), inG = th.zeros();
    for (let i = 0; i < nc; i++) { const tot = liq.n[i] + gaz.n[i]; if (isG[i]) { inL[i] = liq.nL[i]; inG[i] = tot - liq.nL[i]; } else inL[i] = tot; }
    const vol = (n: number[]) => { let v = 0; for (let i = 0; i < nc; i++) if (!isG[i]) v += (Math.max(0, n[i]) * th.comps[i].M) / th.comps[i].rhoLiq; return v; };
    const gases = th.comps.map((_, i) => i).filter((i) => isG[i]), used = rx.map((r) => { const k = r.spec.kinetics, own = k.type === 'monod' ? [k.substrate, k.oxygen] : Object.keys(r.spec.stoich); return r.nu.map((v, i) => (v < 0 && !own.includes(th.ids[i]) ? i : -1)).filter((i) => i >= 0); });
    // Inconnues : débits sortants, liquide puis gaz
    const calc = (y: number[]) => {
      const L = y.slice(0, nc), Q = vol(L) || 1e-30, C = L.map((v) => Math.max(0, v) / Q), Gt = Math.max(1e-30, gases.reduce((a, _i, k) => a + Math.max(0, y[nc + k]), 0)), Ct = sum(C);
      const r = rx.map((e, j) => used[j].reduce((v, i) => (v * C[i]) / (C[i] + 0.01), e.rate(C, T)) * V);
      const tr = gases.map((i, k) => kLa * V * (sum(inG) > 0 ? (Math.max(0, y[nc + k]) / Gt) * (P / Hk[i]) * Ct - C[i] : 0));
      return { C, r, tr, Q, sat: gases.map((i, k) => (Math.max(0, y[nc + k]) / Gt) * (P / Hk[i]) * Ct) };
    };
    const f = (y: number[]) => { const { r, tr } = calc(y), d = inL.map((v, i) => { let g = v - y[i]; rx.forEach((e, j) => { g += e.nu[i] * r[j]; }); return g; }); gases.forEach((i, k) => { d[i] += tr[k]; }); return [...d, ...gases.map((i, k) => inG[i] - y[nc + k] - tr[k])]; };
    // Départ côté productif : substrat presque épuisé, biomasse correspondante
    const y0 = [...inL, ...gases.map((i) => Math.max(1e-9 * sum(inG), inG[i]))], bio = rx.map((r) => (r.spec.kinetics.type === 'monod' ? r.spec.kinetics : null)).find(Boolean), F = Math.max(1e-30, sum(inL)), scale = y0.map((v, i) => Math.max(v, i < nc && !isG[i] ? 1e-4 * F : 1e-6 * F));
    rx.forEach((r) => { const k = r.spec.kinetics; if (k.type !== 'monod') return; const s = th.idx[k.substrate], x = th.idx[k.biomass], e = 0.9 * inL[s]; y0[s] -= e; y0[x] += e * r.nu[x]; });
    gases.forEach((i) => { y0[i] = Math.max(y0[i], 1e-7 * F); });
    const sol = steadyState(f, y0, scale, 1e-2), c = calc(sol.y), xi = c.r;
    // Reconstruction conservative à partir des avancements et des transferts
    const nL = inL.map((v, i) => { let g = v; rx.forEach((e, j) => { g += e.nu[i] * xi[j]; }); return g; }), nG = inG.slice();
    gases.forEach((i, k) => { nL[i] += c.tr[k]; nG[i] -= c.tr[k]; });
    const L = nL.map((v) => Math.max(0, v)), Gz = nG.map((v) => Math.max(0, v)), out = th.build(T, P, L, L.slice(), th.zeros()), event = th.build(T, P, Gz, th.zeros(), Gz.slice());
    const Qr = rx.reduce((a, e, j) => a - xi[j] * e.dHr, 0), Q = out.H + event.H - liq.H - gaz.H - W - Qr, Dl = c.Q / V, alerts = [], ix = bio ? th.idx[bio.biomass] : -1, is = bio ? th.idx[bio.substrate] : -1, io = bio?.oxygen ? th.idx[bio.oxygen] : -1, ko = gases.indexOf(io);
    const made = bio && rx.length ? xi[0] * rx[0].nu[ix] : 0, mu = ix >= 0 && c.C[ix] > 0 ? made / V / c.C[ix] : 0, dO = ko >= 0 && c.sat[ko] > 0 ? c.C[io] / ((0.21 * P * sum(c.C)) / Hk[io]) : 0, X = is >= 0 && inL[is] > 0 ? 1 - L[is] / inL[is] : 0;
    if (!sol.ok) alerts.push(alert('critique', 'BIO_NC', 'Le bilan du bioréacteur n\'a pas convergé.'));
    if (bio && X < 0.02) alerts.push(alert('critique', 'LESSIVAGE', `Lessivage : le taux de dilution (${(Dl * 3600).toFixed(2)} 1/h) dépasse la croissance possible (µmax = ${(bio.muMax * 3600).toFixed(2)} 1/h, réduite par l'oxygène et la température).`));
    else if (ko >= 0 && dO < 0.05) alerts.push(alert('attention', 'LIMITATION_O2', `Oxygène dissous à ${(100 * dO).toFixed(1)} % de la saturation : la culture est limitée par le transfert. Augmentez l'agitation ou l'aération.`));
    if (us > 0.1) alerts.push(alert('attention', 'ENGORGEMENT_AIR', 'Vitesse superficielle du gaz supérieure à 0,1 m/s : risque d\'engorgement de la turbine.'));
    const hold = us / (us + 0.25);
    return result({ out, event }, {
      Q, W, Qr, alerts,
      metrics: [
        M('X', 'Conversion du substrat', X, 'fraction'), M('Cx', 'Biomasse', ix >= 0 ? c.C[ix] * th.comps[ix].M : 0, 'masseVol'), M('dO', 'Oxygène dissous (100 % = saturation à l\'air)', dO, 'fraction'), M('kLa', 'Coefficient kLa', kLa, 'taux'), M('D', 'Taux de dilution', Dl, 'taux'), M('mu', 'Taux de croissance µ', mu, 'taux'),
        M('OTR', 'Transfert d\'oxygène', ko >= 0 ? c.tr[ko] : 0, 'debitMol'), M('PV', 'Puissance d\'agitation', W, 'puissance'), M('Q', 'Chaleur reçue', Q, 'puissance'), M('T', 'Température', T, 'temperature'),
      ],
      visual: { T: [T], level: 0.8, gas: clamp(hold, 0, 0.4), rpm: Nr },
    });
  },
  rtd: ({ liq }, p) => ({ volumes: [numP(p, 'V', 10)], Q: liq.QL, bypass: 0, Vtotal: numP(p, 'V', 10) }),
};
