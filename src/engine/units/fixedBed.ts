/** Lit fixe catalytique : modèle pseudo-homogène 1D axial, perte de charge d'Ergun, point chaud, désactivation. */
import type { Params, StreamState, UnitResult } from '../schema';
import { ratesFromStream, type CompiledReaction } from '../kinetics';
import { clamp } from '../numerics';
import { activeReactions, alert, conversion, limitingReactant, M, N, numP, PIN, POUT, profile, result, RX, S, strP, when, type DynamicModel, type UnitContext, type UnitModel } from './base';
import { cleanFlows } from './reactorCore';
import { R } from '../thermo';

const NZ = 60, NRTD = 60;
interface Bed { L: number; D: number; dp: number; eps: number; rhoB: number; nt: number; U: number; Tc: number; dead: number; A: number; V: number; cooled: boolean }
const bed = (p: Params): Bed => {
  const L = numP(p, 'L', 3), D = numP(p, 'D', 0.03), nt = Math.max(1, Math.round(numP(p, 'nt', 100))), A = (nt * Math.PI * D * D) / 4;
  return { L, D, nt, A, V: A * L, dp: numP(p, 'dp', 0.003), eps: numP(p, 'eps', 0.4), rhoB: numP(p, 'rhoB', 1000), U: numP(p, 'U', 100), Tc: numP(p, 'Tc', 600), dead: clamp(numP(p, 'dead', 0), 0, 0.6), cooled: strP(p, 'mode', 'refroidi') === 'refroidi' };
};
/** Activité initiale : usure uniforme, ou front de désactivation progressant depuis l'entrée */
const activity = (p: Params, z: number) => {
  const a = 1 - clamp(numP(p, 'deact', 0), 0, 1);
  if (strP(p, 'aging', 'front') === 'uniforme') return a;
  return a >= 1 ? 1 : 1 / (1 + Math.exp(-(z - (1 - a)) / 0.045));
};

interface March { T: number[]; X: number[]; P: number[]; r: number[]; out: StreamState; Q: number; Qr: number; rad: number[] }
/** Marche axiale. `Ts` impose la température du solide (dynamique) ; sinon elle suit le gaz. */
function march(s: StreamState, b: Bed, rx: CompiledReaction[], ctx: UnitContext, act: (z: number) => number, lim: number, sub = 12): March {
  const { th } = ctx, nc = th.n, F = s.n.reduce((a, c) => a + c, 0), G = s.m / (b.A * (1 - b.dead)), mu = th.muV(s.T), ap = (4 * b.U) / b.D;
  const T = [s.T], X = [0], P = [s.P], r = [0], rad = [0];
  let xi = rx.map(() => 0), Q = 0, press = s.P, Tg = s.T;
  const at = (x: number[], q: number): StreamState => {
    const n = s.n.slice(); let qr = 0;
    rx.forEach((e, j) => { qr -= x[j] * e.dHr; for (let i = 0; i < nc; i++) n[i] += e.nu[i] * x[j]; });
    const o = th.streamPH(cleanFlows(n).map((v) => Math.max(0, v)), s.H + qr + q, press, Tg, 'G'); Tg = o.T; return o;
  };
  const rate = (o: StreamState, z: number) => ratesFromStream(rx, o, b.rhoB * act(z), b.eps).map((v) => v * b.A * (1 - b.dead));
  const cool = (o: StreamState) => (b.cooled ? ap * b.A * (b.Tc - o.T) : 0);
  let cur = s;
  for (let k = 0; k < NZ; k++) {
    const dz = b.L / NZ;
    let left = dz, h = dz / sub, z = k * dz;
    while (left > 1e-12) {
      h = Math.min(h, left);
      const u = z / b.L, r1 = rate(cur, u), q1 = cool(cur);
      const step = (rr: number[], qq: number, f: number) => at(xi.map((v, j) => v + rr[j] * h * f), Q + qq * h * f);
      const m1 = step(r1, q1, 0.5), r2 = rate(m1, u + h / b.L / 2), q2 = cool(m1), m2 = step(r2, q2, 0.5), r3 = rate(m2, u + h / b.L / 2), q3 = cool(m2), m3 = step(r3, q3, 1), r4 = rate(m3, u + h / b.L), q4 = cool(m3);
      // Contrôle du pas : au plus 6 K ou 4 % du réactif par sous-pas
      const dT = Math.abs(m3.T - cur.T), dx = Math.max(...r2.map((v) => Math.abs(v * h)), 0) / F;
      if ((dT > 6 || dx > 0.03) && h > dz / 4000) { h /= 2; Tg = cur.T; continue; }
      const dxi = r1.map((v, j) => (h / 6) * (v + 2 * r2[j] + 2 * r3[j] + r4[j]));
      // Un pas ne peut pas consommer plus que le réactif présent
      let lim1 = 1; for (let i = 0; i < nc; i++) { let use = 0; rx.forEach((e, j) => { use -= e.nu[i] * dxi[j]; }); if (use > cur.n[i]) lim1 = Math.min(lim1, cur.n[i] / use); }
      xi = xi.map((v, j) => v + lim1 * dxi[j]); Q += (h / 6) * (q1 + 2 * q2 + 2 * q3 + q4);
      const rho = cur.m / (cur.QL + cur.QV), e3 = b.eps ** 3, dP = (150 * mu * (1 - b.eps) ** 2 * (G / rho)) / (e3 * b.dp ** 2) + (1.75 * (1 - b.eps) * G * (G / rho)) / (e3 * b.dp);
      press = Math.max(0.05 * s.P, press - dP * h);
      cur = at(xi, Q); z += h; left -= h;
      if (dT < 1.5 && dx < 0.008) h *= 2;
    }
    T.push(cur.T); P.push(press); X.push(lim >= 0 ? conversion(s, cur, lim) : 0); r.push(rate(cur, (k + 1) / NZ).reduce((a, v) => a + Math.abs(v), 0) / (b.A * b.rhoB));
    // Écart radial : conduction effective, λer estimé par Pe_r = 10
    const cp = th.cpFlow(cur) / cur.m, ler = 0.2 + (G * cp * b.dp) / 10; rad.push(b.cooled ? (b.U * (cur.T - b.Tc) * b.D) / (4 * ler) : 0);
  }
  return { T, X, P, r, out: cur, Q, Qr: rx.reduce((a, e, j) => a - xi[j] * e.dHr, 0), rad };
}

function pack(ctx: UnitContext, p: Params, s: StreamState, b: Bed, m: { T: number[]; X: number[]; P: number[]; r: number[]; rad: number[] }, out: StreamState, Q: number, Qr: number, act: number[], lim: number): UnitResult {
  const z = m.T.map((_, i) => (i / (m.T.length - 1)) * b.L), hot = Math.max(...m.T), ih = m.T.indexOf(hot), dP = s.P - m.P[m.P.length - 1], Tmax = numP(p, 'Tmax', 750), alerts = [];
  if (hot > Tmax) alerts.push(alert('critique', 'EMBALLEMENT', `Point chaud à ${(hot - 273.15).toFixed(0)} °C (z = ${z[ih].toFixed(2)} m), au-dessus de la limite de ${(Tmax - 273.15).toFixed(0)} °C : emballement et frittage du catalyseur.`));
  else if (hot > Tmax - 25) alerts.push(alert('attention', 'POINT_CHAUD', `Point chaud à ${(hot - 273.15).toFixed(0)} °C, à moins de 25 K de la limite.`));
  if (dP > 0.3 * s.P) alerts.push(alert('attention', 'PERTE_CHARGE', `Perte de charge de ${(dP / 1e5).toFixed(2)} bar, supérieure à 30 % de la pression d'entrée.`));
  if (b.dead > 0) alerts.push(alert(b.dead > 0.15 ? 'attention' : 'info', 'ZONE_MORTE', `${(100 * b.dead).toFixed(0)} % de la section ne participe pas : passages préférentiels et conversion réduite.`));
  if (b.L / b.dp < 50) alerts.push(alert('info', 'PISTON', 'L/dp < 50 : l\'hypothèse d\'écoulement piston est douteuse.'));
  if (s.beta < 1) alerts.push(alert('attention', 'LIQUIDE', 'Du liquide est présent à l\'entrée : le modèle suppose une phase gazeuse unique.'));
  const mean = act.reduce((a, v) => a + v, 0) / act.length;
  return result({ out }, {
    Q, Qr, alerts,
    metrics: [
      ...(lim >= 0 ? [M('X', `Conversion (${ctx.th.comps[lim].name})`, conversion(s, out, lim), 'fraction')] : []), M('Thot', 'Température du point chaud', hot, 'temperature'), M('zhot', 'Position du point chaud', z[ih], 'longueur'), M('T', 'Température de sortie', out.T, 'temperature'),
      M('dP', 'Perte de charge (Ergun)', dP, 'perteCharge'), M('dTr', 'Écart radial maximal estimé', Math.max(...m.rad.map(Math.abs)), 'dT'), M('act', 'Activité moyenne du catalyseur', mean, 'fraction'), M('mcat', 'Masse de catalyseur', b.V * b.rhoB, 'masse'), M('Qr', 'Chaleur dégagée', Qr, 'puissance'), M('Q', 'Chaleur reçue', Q, 'puissance'),
    ],
    profiles: [
      profile('T', 'Température axiale', ['Position', 'longueur', z], ['Température', 'temperature'], [{ name: 'Lit', y: m.T }]), ...(lim >= 0 ? [profile('X', 'Conversion axiale', ['Position', 'longueur', z], ['Conversion', 'fraction'], [{ name: ctx.th.comps[lim].name, y: m.X }])] : []),
      profile('a', 'Activité du catalyseur', ['Position', 'longueur', z], ['Activité', 'fraction'], [{ name: 'Activité', y: act }]), profile('P', 'Pression', ['Position', 'longueur', z], ['Pression', 'pression'], [{ name: 'P', y: m.P }]),
    ],
    visual: { T: m.T, profile: act },
  });
}

/** Dynamique : inertie thermique du solide et désactivation ; gaz quasi stationnaire (temps de séjour << temps thermique). */
const NC = 150;
const dynamic: DynamicModel = {
  applies: ({ in: s }) => s.beta > 0.999,
  init: ({ in: s }, p, _c, ss, cold) => { const T = ss && !cold ? ss.visual.T : null, y: number[] = []; for (let k = 0; k < NC; k++) y.push(T ? T[Math.round(((k + 0.5) / NC) * (T.length - 1))] : s.T); for (let k = 0; k < NC; k++) y.push(activity(p, (k + 0.5) / NC)); return y; },
  atol: () => [...new Array<number>(NC).fill(0.05), ...new Array<number>(NC).fill(1e-4)],
  horizon: ({ in: s }, p, { th }) => { const b = bed(p); return (6 * b.V * b.rhoB * numP(p, 'cpS', 1000)) / (th.cpFlow(s) || 1); },
  deriv: (_t, y, { in: s }, p, ctx) => cells(y, s, p, ctx).d,
  output: (_t, y, { in: s }, p, ctx) => {
    const c = cells(y, s, p, ctx), b = bed(p), rx = activeReactions(p, ctx), lim = limitingReactant(s.n, rx), r = pack(ctx, p, s, b, { T: [...c.Ts], X: c.X, P: c.P, r: c.r, rad: c.Ts.map(() => 0) }, c.out, c.Q, c.Qr, y.slice(NC), lim);
    r.accM = 0; r.accH = c.acc; r.metrics = r.metrics.filter((q) => q.key !== 'dTr'); return r;
  },
  stiff: false,
};
function cells(y: number[], s: StreamState, p: Params, ctx: UnitContext) {
  const { th } = ctx, b = bed(p), rx = activeReactions(p, ctx), nc = th.n, dV = (b.V * (1 - b.dead)) / NC, G = s.m / (b.A * (1 - b.dead)), kd = numP(p, 'kd', 0), Ed = 60000, cap = (b.V / NC) * b.rhoB * numP(p, 'cpS', 1000), lim = limitingReactant(s.n, rx);
  const UA = b.cooled ? ((4 * b.U) / b.D) * (b.V / NC) : 0;
  const d = new Array<number>(2 * NC).fill(0), X: number[] = [], P: number[] = [], rr: number[] = [], e3 = b.eps ** 3, dz = b.L / NC;
  let n = s.n.slice(), T = s.T, Hin = th.HV(n, T), Q = 0, Qr = 0, acc = 0, press = s.P;
  // Écart d'enthalpie de mélange entre le courant d'entrée et la somme des gaz purs, conservé jusqu'à la sortie
  const H0 = s.H - Hin, n0 = s.n[Math.max(0, lim)];
  for (let k = 0; k < NC; k++) {
    const Ts = y[k], a = clamp(y[NC + k], 0, 1), F = n.reduce((u, v) => u + v, 0), QV = (F * R * Ts) / press, film: StreamState = { T: Ts, P: press, n, nL: s.nL, nV: n, beta: 1, H: 0, m: s.m, QL: 0, QV };
    let r = ratesFromStream(rx, film, b.rhoB * a, b.eps).map((v) => v * dV);
    // Écoulement piston dans la cellule : consommation 1 - exp(-x) au lieu de x, exacte au premier ordre
    let f = 1; for (let i = 0; i < nc; i++) { let use = 0; rx.forEach((e, j) => { use -= e.nu[i] * r[j]; }); const x = use / Math.max(n[i], 1e-30); if (x > 1e-9) f = Math.min(f, (1 - Math.exp(-x)) / x); }
    r = r.map((v) => v * f);
    const nn = n.slice(); let q = 0;
    rx.forEach((e, j) => { q -= r[j] * e.dHr; for (let i = 0; i < nc; i++) nn[i] = Math.max(0, nn[i] + e.nu[i] * r[j]); });
    // Pseudo-homogène, comme en régime permanent : le gaz sort à la température du solide, qui ferme le bilan de la cellule
    // Température du solide à la face de sortie : pente limitée (minmod), pour réduire la diffusion numérique
    const ga = k ? Ts - y[k - 1] : 2 * (Ts - s.T), gb = k < NC - 1 ? y[k + 1] - Ts : ga, sl = ga * gb > 0 ? Math.sign(ga) * Math.min(Math.abs(ga), Math.abs(gb)) : 0;
    const Tout = Ts + sl / 2, Hout = th.HV(nn, Tout), qw = UA * (b.Tc - Ts), net = Hin - Hout + q + qw;
    d[k] = net / cap; acc += net; Q += qw; Qr += q;
    d[NC + k] = kd ? -kd * a * Math.exp((-Ed / R) * (1 / Ts - 1 / 673.15)) : 0;
    const u = (F * R * T) / press / (b.A * (1 - b.dead)), mu = th.muV(T);
    press = Math.max(0.05 * s.P, press - ((150 * mu * (1 - b.eps) ** 2 * u) / (e3 * b.dp ** 2) + (1.75 * (1 - b.eps) * G * u) / (e3 * b.dp)) * dz);
    n = nn; T = Tout; Hin = Hout; X.push(lim >= 0 && n0 > 0 ? 1 - n[lim] / n0 : 0); P.push(press); rr.push(r.reduce((x, v) => x + v, 0));
  }
  return { d, out: th.streamPH(cleanFlows(n), Hin + H0, press, T, 'G'), Q, Qr, acc, X, P, r: rr, Ts: y.slice(0, NC) };
}

export const fixedBed: UnitModel = {
  type: 'fixed_bed', label: 'Lit fixe catalytique', category: 'Réaction', description: 'Réacteur multitubulaire à catalyseur solide',
  ports: [PIN, POUT],
  params: [
    N('L', 'Longueur du lit', 'longueur', 3, 0.05, 50), N('D', 'Diamètre des tubes', 'petiteLongueur', 0.03, 0.002, 10), N('nt', 'Nombre de tubes', 'none', 100, 1, 1e5), N('dp', 'Diamètre des grains', 'petiteLongueur', 0.003, 1e-4, 0.1), N('eps', 'Porosité du lit', 'fraction', 0.4, 0.2, 0.9), N('rhoB', 'Masse volumique apparente du lit', 'masseVol', 1000, 10, 5000),
    S('mode', 'Régime thermique', 'refroidi', [['refroidi', 'Refroidi par la paroi'], ['adiabatique', 'Adiabatique']]), when(N('Tc', 'Température du fluide caloporteur', 'temperature', 600, 150, 1500), (p) => p.mode !== 'adiabatique'), when(N('U', 'Coefficient U à la paroi', 'U', 100, 0, 5000), (p) => p.mode !== 'adiabatique'),
    N('deact', 'Catalyseur désactivé', 'fraction', 0, 0, 0.95), S('aging', 'Désactivation', 'front', [['front', 'Front depuis l\'entrée'], ['uniforme', 'Uniforme']]), N('kd', 'Constante de désactivation à 400 °C', 'taux', 0, 0, 1), N('dead', 'Section en zone morte', 'fraction', 0, 0, 0.6), N('cpS', 'Cp du solide (J/kg/K)', 'none', 1000, 100, 5000), N('Tmax', 'Température limite', 'temperature', 750, 300, 2000), RX,
  ],
  assumptions: [
    'Modèle pseudo-homogène 1D axial : gaz et solide à la même température en régime permanent, pas de résistance interne aux grains (efficacité = 1)',
    'Perte de charge d\'Ergun (150 et 1,75) à viscosité d\'entrée ; gaz parfait, phase gazeuse seule',
    'L\'écart radial est une estimation U·(T-Tc)·D/(4·λer), avec λer = 0,2 + G·cp·dp/10 ; ce n\'est pas un modèle 2D',
    'Zone morte : fraction de section sans écoulement ni réaction. Désactivation : front sigmoïde ou activité uniforme',
    `En dynamique : ${NC} cellules, gaz et solide à la même température, inertie du solide seule (gaz quasi stationnaire), schéma décentré du second ordre, désactivation du premier ordre (E = 60 kJ/mol)`,
  ],
  solve: ({ in: s }, p, ctx) => {
    const b = bed(p), rx = activeReactions(p, ctx), lim = limitingReactant(s.n, rx), m = march(s, b, rx, ctx, (z) => activity(p, z), lim);
    return pack(ctx, p, s, b, m, m.out, m.Q, m.Qr, m.T.map((_, i) => activity(p, i / NZ)), lim);
  },
  dynamic,
  rtd: ({ in: s }, p, _c, r) => { const b = bed(p), o = r.outlets.out, V = b.V * b.eps * (1 - b.dead); return { volumes: new Array<number>(NRTD).fill(V / NRTD), Q: (s.QV + s.QL + o.QV + o.QL) / 2, bypass: 0, Vtotal: b.V * b.eps }; },
};
