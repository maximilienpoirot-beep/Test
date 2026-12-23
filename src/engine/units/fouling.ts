/** Encrassement progressif des échangeurs (Kern et Seaton) : Rf tend vers une valeur asymptotique. */
import type { DynamicModel, ParamSpec, UnitModel } from './base';
import { alert, M, N, numP, strP } from './base';

export const foulingParams: ParamSpec[] = [
  { ...N('RfInf', 'Encrassement asymptotique (m²·K/W)', 'none', 1.5e-3, 0, 0.1, 'Marche dynamique seulement'), when: (p) => p.uMode !== 'impose' }, { ...N('tauF', 'Constante de temps d\'encrassement', 'duree', 30 * 86400, 60, 1e9, 'Marche dynamique seulement'), when: (p) => p.uMode !== 'impose' },
];
export const FOULING_NOTE = 'En dynamique : encrassement de Kern et Seaton, dRf/dt = (Rf∞ - Rf)/τ ; inertie thermique négligée devant l\'encrassement';
/** Ajoute à un modèle d'échangeur la dynamique lente de sa résistance d'encrassement */
export function withFouling(m: UnitModel): UnitModel {
  const dynamic: DynamicModel = {
    applies: ({ hin, cin }, p) => strP(p, 'uMode', 'calcule') !== 'impose' && hin.m > 0 && cin.m > 0,
    init: (_i, p, _c, _s, cold) => [cold ? 0 : numP(p, 'Rf', 0)], atol: () => [1e-9], horizon: (_i, p) => 3 * numP(p, 'tauF', 30 * 86400),
    deriv: (_t, [r], _i, p) => [(numP(p, 'RfInf', 1.5e-3) - r) / numP(p, 'tauF', 30 * 86400)],
    output: (_t, [r], i, p, c) => { const o = m.solve(i, { ...p, Rf: Math.max(0, r) }, c), Uc = m.solve(i, { ...p, Rf: 0 }, c).metrics.find((q) => q.key === 'U')?.value ?? 0, U = o.metrics.find((q) => q.key === 'U')?.value ?? 0; o.metrics.splice(1, 0, M('Rf', 'Résistance d\'encrassement (m²·K/W)', r, 'none'), M('prop', 'U actuel / U propre', Uc > 0 ? U / Uc : 1, 'fraction')); if (Uc > 0 && U / Uc < 0.6) o.alerts.push(alert('attention', 'ENCRASSEMENT', `Le coefficient U est tombé à ${((100 * U) / Uc).toFixed(0)} % de sa valeur propre : prévoyez un nettoyage.`)); return o; },
  };
  return { ...m, params: [...m.params, ...foulingParams], assumptions: [...m.assumptions, FOULING_NOTE], dynamic };
}
