/** Réactions types réutilisables. Les constantes marquées « pédagogique » sont des ordres de grandeur, pas des données de conception. */
import type { ReactionSpec } from './schema';

export const RX_LIB: Record<string, ReactionSpec> = {
  hydratation_op: {
    id: 'hydratation_op', name: 'Hydratation de l\'oxyde de propylène', stoich: { oxyde_propylene: -1, eau: -1, propylene_glycol: 1 }, dHr: -84670, phase: 'L',
    kinetics: { type: 'puissance', k0: 4.711e9, Ea: 75362, orders: { oxyde_propylene: 1 } },
  },
  hydrogenation: {
    id: 'hydrogenation', name: 'Hydrogénation du benzène (pédagogique)', stoich: { benzene: -1, h2: -3, cyclohexane: 1 }, dHr: -205300, phase: 'G',
    kinetics: { type: 'langmuir', k0: 0.155, Ea: 55000, orders: { benzene: 1, h2: 1 }, adsorption: [{ comp: 'benzene', K0: 5.4e-6, dHads: -30000 }], exponent: 2 },
  },
  esterification: {
    id: 'esterification', name: 'Estérification acide acétique + éthanol', stoich: { acide_acetique: -1, ethanol: -1, acetate_ethyle: 1, eau: 1 }, dHr: -4000, phase: 'L',
    kinetics: { type: 'puissance', k0: 0.85, Ea: 54000, orders: { acide_acetique: 1, ethanol: 1 }, reversible: { Keq: 4, Tref: 298.15 } },
  },
};
export const reactionsOf = (...ids: string[]): ReactionSpec[] => ids.map((i) => { const r = RX_LIB[i]; if (!r) throw new Error(`Réaction inconnue : ${i}`); return structuredClone(r); });
