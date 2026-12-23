/** Réacteur piston tubulaire : bilans matière et énergie intégrés le long de l'axe. */
import type { StreamState } from '../schema';
import { ratesFromStream } from '../kinetics';
import { integrate } from '../numerics';
import { activeReactions, alert, conversion, limitingReactant, M, N, numP, PIN, POUT, profile, result, RX, strP, when, type UnitModel } from './base';
import { asForce, phaseParam, thermalParams } from './cstr';
import { cleanFlows } from './reactorCore';
import { tanksDynamic } from './tanks';

const CELLS = 25;
const vol = (p: Record<string, unknown>) => { const L = typeof p.L === 'number' ? p.L : 10, D = typeof p.D === 'number' ? p.D : 0.1; return (Math.PI * D * D * L) / 4; };

export const pfr: UnitModel = {
  type: 'pfr', label: 'Réacteur piston', category: 'Réaction', description: 'Tube sans mélange axial, profils le long de l\'axe',
  ports: [PIN, POUT],
  params: [
    N('L', 'Longueur', 'longueur', 10, 0.01, 1e5), N('D', 'Diamètre intérieur', 'petiteLongueur', 0.1, 1e-3, 20), ...thermalParams.map((q) => (q.key === 'UA' ? when({ ...q, label: 'UA total de la double enveloppe' }, (p) => p.mode === 'refroidi') : q)),
    phaseParam, N('Tmax', 'Température limite de sécurité', 'temperature', 673.15, 273.15, 2500), RX,
  ],
  assumptions: [
    'Écoulement piston idéal : ni dispersion axiale, ni gradient radial, glissement nul entre phases',
    'Pression uniforme (perte de charge négligée) ; fluide caloporteur à température constante',
    'Intégration de dF_i/dV = Σν_i·r et du bilan d\'enthalpie, RK4 à pas adaptatif (tolérance 1e-8)',
    `En dynamique, le tube liquide est découpé en ${CELLS} cellules agitées, ce qui ajoute une légère dispersion numérique`,
  ],
  solve: ({ in: s }, p, ctx) => {
    const { th } = ctx, V = vol(p), L = numP(p, 'L', 10), rx = activeReactions(p, ctx), nc = th.n, mode = strP(p, 'mode', 'refroidi'), force = asForce(strP(p, 'phase', 'auto')), P = s.P;
    const UAv = mode === 'refroidi' ? numP(p, 'UA', 0) / V : 0, Tc = numP(p, 'Tc', 293.15), Ts = numP(p, 'Tset', 323.15);
    let Tg = mode === 'isotherme' ? Ts : s.T;
    // y = [avancements, chaleur échangée] : la matière et l'énergie sont conservées par construction
    const state = (y: number[]): StreamState => {
      const n = s.n.slice(); let qr = 0;
      rx.forEach((r, j) => { qr -= y[j] * r.dHr; for (let i = 0; i < nc; i++) n[i] += r.nu[i] * y[j]; });
      const c = cleanFlows(n).map((v) => Math.max(0, v));
      if (mode === 'isotherme') return th.streamTP(c, Ts, P, force);
      const o = th.streamPH(c, s.H + qr + y[rx.length], P, Tg, force); Tg = o.T; return o;
    };
    const F = s.n.reduce((a, b) => a + b, 0), xs: number[] = [], T: number[] = [], X: number[] = [], lim = limitingReactant(s.n, rx);
    const f = (_z: number, y: number[]) => { const o = state(y); return [...ratesFromStream(rx, o, 0, 1, true).map((r) => r * V), mode === 'refroidi' ? UAv * V * (Tc - o.T) : 0]; };
    let last = -1;
    const rec = (z: number, y: number[]) => { if (z - last < 0.012 && z < 1) return; last = z; const o = state(y); xs.push(z * L); T.push(o.T); if (lim >= 0) X.push(conversion(s, o, lim)); };
    const y0 = new Array<number>(rx.length + 1).fill(0);
    rec(0, y0);
    const sol = integrate(f, y0, 0, 1, { rtol: 1e-8, atol: [...rx.map(() => 1e-10 * F), 1e-6 * (Math.abs(s.H) + F * 1000)], hMax: 0.03, h0: 1e-4, onStep: rec });
    const out = state(sol.y);
    const Qr = rx.reduce((a, r, j) => a - sol.y[j] * r.dHr, 0), Q = mode === 'isotherme' ? out.H - s.H - Qr : sol.y[rx.length];
    const hot = Math.max(...T), alerts = [];
    if (!sol.ok) alerts.push(alert('critique', 'RAIDE', 'Intégration axiale interrompue : gradients trop raides.'));
    if (hot > numP(p, 'Tmax', 673.15)) alerts.push(alert('critique', 'EMBALLEMENT', `Point chaud à ${(hot - 273.15).toFixed(0)} °C, au-dessus de la limite de sécurité.`));
    if (!rx.length) alerts.push(alert('info', 'SANS_REACTION', 'Aucune réaction active dans ce réacteur.'));
    return result({ out }, {
      Q, Qr, alerts,
      metrics: [
        ...(lim >= 0 ? [M('X', `Conversion (${th.comps[lim].name})`, conversion(s, out, lim), 'fraction')] : []), M('T', 'Température de sortie', out.T, 'temperature'), M('Thot', 'Température maximale', hot, 'temperature'),
        M('V', 'Volume', V, 'volume'), M('tau', 'Temps de passage V/Qe', V / (s.QL + s.QV || 1), 'temps'), M('u', 'Vitesse en entrée', ((s.QL + s.QV) * L) / V, 'vitesse'), M('Qr', 'Chaleur dégagée par la réaction', Qr, 'puissance'), M('Q', 'Chaleur reçue', Q, 'puissance'),
      ],
      profiles: [profile('T', 'Température le long du tube', ['Position', 'longueur', xs], ['Température', 'temperature'], [{ name: 'T', y: T }]), ...(lim >= 0 ? [profile('X', 'Conversion le long du tube', ['Position', 'longueur', xs], ['Conversion', 'fraction'], [{ name: th.comps[lim].name, y: X }])] : [])],
      // Profil rééchantillonné à pas régulier pour la 3D
      visual: { T: Array.from({ length: 41 }, (_, k) => { const x = (k / 40) * L; let i = 1; while (i < xs.length - 1 && xs[i] < x) i++; return T[i - 1] + ((T[i] - T[i - 1]) * (x - xs[i - 1])) / (xs[i] - xs[i - 1] || 1); }) },
    });
  },
  dynamic: tanksDynamic(() => CELLS, vol, () => 0),
  rtd: ({ in: s }, p, _c, r) => { const o = r.outlets.out, V = vol(p), Q = (s.QL + s.QV + o.QL + o.QV) / 2, k = 200; return { volumes: new Array<number>(k).fill(V / k), Q, bypass: 0, Vtotal: V }; },
};
