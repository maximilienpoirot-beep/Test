import { preset, type Preset } from './build';
export type { Preset } from './build';

export const PRESETS: Preset[] = [
  preset('hx', 1, 'Échangeur double tube', 'Comparer le contre-courant et le co-courant sur deux débits d\'eau.',
    ['Passez de contre-courant à co-courant : la puissance baisse et la sortie froide ne peut plus dépasser la sortie chaude.', 'Doublez la longueur : l\'efficacité augmente de moins en moins vite.'],
    ['eau'], [], [
      ['chaud', 'feed', 'Eau chaude', 0, 0, { T: 363.15, P: 3e5, flows: { eau: 55 } }], ['froid', 'feed', 'Eau froide', 0, 220, { T: 288.15, P: 3e5, flows: { eau: 70 } }],
      ['E1', 'hx_double_pipe', 'E-101', 300, 90, { L: 40, Di: 0.04, De: 0.065 }], ['s1', 'product', 'Eau refroidie', 640, 0], ['s2', 'product', 'Eau réchauffée', 640, 220],
    ], ['chaud.out>E1.hin', 'froid.out>E1.cin', 'E1.hout>s1.in', 'E1.cout>s2.in']),

  preset('cstr', 3, 'RPA exothermique refroidi', 'Hydratation de l\'oxyde de propylène : sensibilité à la température d\'emballement.',
    ['Montez la température de l\'alimentation de 24 à 45 °C : le réacteur s\'allume brutalement.', 'Choisissez la branche « haute température » pour voir le second régime permanent.', 'Augmentez UA pour éteindre le réacteur.'],
    ['eau', 'methanol', 'oxyde_propylene', 'propylene_glycol'], ['hydratation_op'], [
      ['A', 'feed', 'Alimentation OP', 0, 80, { T: 297.15, P: 5e5, flows: { oxyde_propylene: 5.42, methanol: 9.06, eau: 101.1 }, phase: 'L' }],
      ['R1', 'cstr', 'R-101', 300, 80, { V: 1.136, P: 5e5, mode: 'refroidi', UA: 2110, Tc: 302.6, phase: 'L', Tmax: 345 }], ['s', 'product', 'Propylène glycol', 620, 80],
    ], ['A.out>R1.in', 'R1.out>s.in']),

  preset('flash', 5, 'Ballon séparateur gaz-liquide', 'Détente d\'un mélange d\'aromatiques chaud, puis séparation avec entraînement de gouttes.',
    ['Réduisez le diamètre du ballon à 0,4 m : la vitesse du gaz dépasse la limite de Souders-Brown.', 'Baissez la température du flash vers le point de bulle.'],
    ['benzene', 'toluene', 'cyclohexane', 'n2'], [], [
      ['F', 'feed', 'Mélange chaud', 0, 90, { T: 430, P: 1e6, flows: { benzene: 12, toluene: 16, cyclohexane: 6, n2: 0.6 } }], ['V1', 'valve', 'V-101', 230, 90, { Pout: 1.3e5 }],
      ['B1', 'flash_vl', 'B-101', 450, 90, { mode: 'PQ', Q: 0, P: 1.3e5, D: 0.55, Hb: 3, tLiq: 120 }], ['g', 'product', 'Vapeur', 760, 0], ['l', 'product', 'Liquide', 760, 200],
    ], ['F.out>V1.in', 'V1.out>B1.in', 'B1.vap>g.in', 'B1.liq>l.in']),

  preset('boucle', 7, 'Boucle réaction, séparation, recyclage', 'Production de cyclohexane avec recyclage de l\'hydrogène : effet de la purge sur l\'accumulation du méthane.',
    ['Fermez la purge (0 %) : le méthane s\'accumule et le bilan ne se ferme plus.', 'Ouvrez la purge à 30 % : moins d\'inerte, mais de l\'hydrogène perdu.'],
    ['benzene', 'cyclohexane', 'h2', 'ch4'], ['hydrogenation'], [
      ['Fb', 'feed', 'Benzène', 0, 0, { T: 300, P: 2e6, flows: { benzene: 1 } }], ['Fh', 'feed', 'Hydrogène (2 % CH4)', 0, 170, { T: 300, P: 2e6, flows: { h2: 3.2, ch4: 0.065 } }],
      ['M1', 'mixer', 'M-101', 230, 90], ['R1', 'cstr', 'R-101', 430, 94, { V: 2.5, P: 2e6, mode: 'isotherme', Tset: 480, phase: 'G', wCat: 800, Tmax: 540 }],
      ['B1', 'flash_vl', 'B-101', 690, 94, { mode: 'TP', T: 308, P: 1.9e6, D: 0.5, Hb: 2 }], ['P1', 'splitter', 'Purge', 920, -60, { purge: 0.05 }], ['K1', 'pump_compressor', 'K-101', 640, -250, { Pout: 2e6, eta: 0.75 }],
      ['pg', 'product', 'Gaz de purge', 1160, -20], ['pc', 'product', 'Cyclohexane', 960, 210],
    ], ['Fb.out>M1.in1', 'Fh.out>M1.in2', 'M1.out>R1.in', 'R1.out>B1.in', 'B1.vap>P1.in', 'B1.liq>pc.in', 'P1.out1>K1.in', 'P1.out2>pg.in', 'K1.out>M1.in3']),
];
