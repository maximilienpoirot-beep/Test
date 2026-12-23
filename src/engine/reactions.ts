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
  methanation: {
    id: 'methanation', name: 'Méthanation du CO (pédagogique)', stoich: { co: -1, h2: -3, ch4: 1, eau: 1 }, dHr: -250100, phase: 'G',
    kinetics: { type: 'langmuir', k0: 4.0e6, Ea: 95000, orders: { co: 1 }, adsorption: [{ comp: 'co', K0: 1.2e-6, dHads: -45000 }], exponent: 2 },
  },
  polymerisation_styrene: {
    // Constantes de propagation et de terminaison : ordres de grandeur de la littérature (Hui et Hamielec)
    id: 'polymerisation_styrene', name: 'Polymérisation radicalaire du styrène', stoich: { styrene: -1, polystyrene: 1 }, dHr: -70000, phase: 'L',
    kinetics: { type: 'polymerisation', monomer: 'styrene', initiator: 'amorceur', polymer: 'polystyrene', f: 0.6, kd: { k0: 1.7e14, Ea: 125500 }, kp: { k0: 1.051e4, Ea: 29570 }, kt: { k0: 1.255e6, Ea: 7020 }, gel: 2 },
  },
  decomposition_amorceur: {
    id: 'decomposition_amorceur', name: 'Décomposition du peroxyde', stoich: { amorceur: -1, residu_amorceur: 1 }, dHr: -120000, phase: 'L',
    kinetics: { type: 'puissance', k0: 1.7e14, Ea: 125500, orders: { amorceur: 1 } },
  },
  croissance_aerobie: {
    id: 'croissance_aerobie', name: 'Croissance aérobie sur glucose', stoich: { substrat: -1, o2: -2.22, nh3: -0.72, biomasse: 3.6, co2: 2.4, eau: 3.84 }, dHr: -1.02e6, phase: 'L',
    kinetics: { type: 'monod', biomass: 'biomasse', substrate: 'substrat', oxygen: 'o2', muMax: 1.1e-4, Ks: 0.5, KO2: 0.003, Topt: 310.15, dT: 12 },
  },
};
export const reactionsOf = (...ids: string[]): ReactionSpec[] => ids.map((i) => { const r = RX_LIB[i]; if (!r) throw new Error(`Réaction inconnue : ${i}`); return structuredClone(r); });
