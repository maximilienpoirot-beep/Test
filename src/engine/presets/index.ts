import { preset, type Preset } from './build';
export type { Preset } from './build';

export const PRESETS: Preset[] = [
  preset('hx', 1, 'Échangeur double tube', 'Comparer le contre-courant et le co-courant sur deux débits d\'eau.',
    ['Passez de contre-courant à co-courant : la puissance baisse et la sortie froide ne peut plus dépasser la sortie chaude.', 'Doublez la longueur : l\'efficacité augmente de moins en moins vite.'],
    ['eau'], [], [
      ['chaud', 'feed', 'Eau chaude', 0, 0, { T: 363.15, P: 3e5, flows: { eau: 55 } }], ['froid', 'feed', 'Eau froide', 0, 220, { T: 288.15, P: 3e5, flows: { eau: 70 } }],
      ['E1', 'hx_double_pipe', 'E-101', 300, 90, { L: 40, Di: 0.04, De: 0.065 }], ['s1', 'product', 'Eau refroidie', 640, 0], ['s2', 'product', 'Eau réchauffée', 640, 220],
    ], ['chaud.out>E1.hin', 'froid.out>E1.cin', 'E1.hout>s1.in', 'E1.cout>s2.in']),

  preset('calandre', 2, 'Échangeur tubes-calandre', 'Rôle des chicanes, des passes et des fuites dans un faisceau tubulaire.',
    ['Passez de 8 à 20 chicanes : le coefficient U augmente, et la perte de charge aussi.', 'Choisissez une seule passe : meilleur contre-courant, mais vitesse plus faible dans les tubes.', 'Lancez la dynamique : l\'encrassement réduit la puissance au fil des semaines.'],
    ['eau'], [], [
      ['chaud', 'feed', 'Eau chaude', 0, 0, { T: 368.15, P: 6e5, flows: { eau: 550 } }], ['froid', 'feed', 'Eau de refroidissement', 0, 230, { T: 293.15, P: 4e5, flows: { eau: 600 } }],
      ['E1', 'hx_shell_tube', 'E-201', 300, 100, { nt: 120, L: 4, passes: 2, baffles: 8 }], ['s1', 'product', 'Eau refroidie', 640, 0], ['s2', 'product', 'Eau réchauffée', 640, 230],
    ], ['chaud.out>E1.hin', 'froid.out>E1.cin', 'E1.hout>s1.in', 'E1.cout>s2.in']),

  preset('cstr', 3, 'RPA exothermique refroidi', 'Hydratation de l\'oxyde de propylène : sensibilité à la température d\'emballement.',
    ['Montez la température de l\'alimentation de 24 à 45 °C : le réacteur s\'allume brutalement.', 'Choisissez la branche « haute température » pour voir le second régime permanent.', 'Augmentez UA pour éteindre le réacteur.'],
    ['eau', 'methanol', 'oxyde_propylene', 'propylene_glycol'], ['hydratation_op'], [
      ['A', 'feed', 'Alimentation OP', 0, 80, { T: 297.15, P: 5e5, flows: { oxyde_propylene: 5.42, methanol: 9.06, eau: 101.1 }, phase: 'L' }],
      ['R1', 'cstr', 'R-101', 300, 80, { V: 1.136, P: 5e5, mode: 'refroidi', UA: 2110, Tc: 302.6, phase: 'L', Tmax: 345 }], ['s', 'product', 'Propylène glycol', 620, 80],
    ], ['A.out>R1.in', 'R1.out>s.in']),

  preset('cascade', 4, 'Cascade de cuves contre réacteur piston', 'À volume égal, comparer conversion et distribution des temps de séjour.',
    ['Injectez le traceur : la courbe de la cascade s\'étale, celle du piston forme un pic au temps de passage.', 'Passez de 3 à 10 cuves : la conversion se rapproche de celle du piston.', 'Réduisez à 1 cuve : la conversion tombe à celle d\'un RPA.'],
    ['eau', 'methanol', 'oxyde_propylene', 'propylene_glycol', 'traceur'], ['hydratation_op'], [
      ['A', 'feed', 'Alimentation OP', 0, 130, { T: 313.15, P: 5e5, flows: { oxyde_propylene: 5, methanol: 9, eau: 110 }, phase: 'L' }], ['T1', 'splitter', 'Partage', 200, 130, { purge: 0.5 }],
      ['R1', 'cstr_cascade', 'R-401', 420, 0, { N: 3, V: 1.5, P: 5e5, mode: 'isotherme', Tset: 313.15, phase: 'L' }], ['R2', 'pfr', 'R-402', 420, 260, { L: 21.2, D: 0.3, mode: 'isotherme', Tset: 313.15, phase: 'L' }],
      ['s1', 'product', 'Sortie cascade', 760, 0], ['s2', 'product', 'Sortie piston', 760, 260],
    ], ['A.out>T1.in', 'T1.out1>R1.in', 'T1.out2>R2.in', 'R1.out>s1.in', 'R2.out>s2.in']),

  preset('flash', 5, 'Ballon séparateur gaz-liquide', 'Détente d\'un mélange d\'aromatiques chaud, puis séparation avec entraînement de gouttes.',
    ['Réduisez le diamètre du ballon à 0,4 m : la vitesse du gaz dépasse la limite de Souders-Brown.', 'Baissez la température du flash vers le point de bulle.'],
    ['benzene', 'toluene', 'cyclohexane', 'n2'], [], [
      ['F', 'feed', 'Mélange chaud', 0, 90, { T: 430, P: 1e6, flows: { benzene: 12, toluene: 16, cyclohexane: 6, n2: 0.6 } }], ['V1', 'valve', 'V-101', 230, 90, { Pout: 1.3e5 }],
      ['B1', 'flash_vl', 'B-101', 450, 90, { mode: 'PQ', Q: 0, P: 1.3e5, D: 0.55, Hb: 3, tLiq: 120 }], ['g', 'product', 'Vapeur', 760, 0], ['l', 'product', 'Liquide', 760, 200],
    ], ['F.out>V1.in', 'V1.out>B1.in', 'B1.vap>g.in', 'B1.liq>l.in']),

  preset('distillation', 6, 'Distillation benzène-toluène', 'Pureté, reflux et engorgement d\'une colonne à plateaux.',
    ['Montez le taux de reflux de 2 à 5 : le distillat est plus pur, mais la colonne s\'engorge.', 'Réduisez l\'efficacité de Murphree à 0,4 : la séparation se dégrade.', 'Élargissez la colonne à 2 m : plus d\'engorgement, mais les plateaux pleurent.'],
    ['benzene', 'toluene'], [], [
      ['F', 'feed', 'Aromatiques', 0, 130, { T: 340, P: 2e5, flows: { benzene: 12, toluene: 12 }, phase: 'L' }], ['C1', 'distillation_trays', 'C-601', 320, 130, { N: 20, feed: 10, R: 2, dF: 0.5, D: 1.2 }],
      ['d', 'product', 'Distillat (benzène)', 640, 0], ['b', 'product', 'Résidu (toluène)', 640, 260],
    ], ['F.out>C1.in', 'C1.dist>d.in', 'C1.res>b.in']),

  preset('boucle', 7, 'Boucle réaction, séparation, recyclage', 'Production de cyclohexane avec recyclage de l\'hydrogène : effet de la purge sur l\'accumulation du méthane.',
    ['Fermez la purge (0 %) : le méthane s\'accumule et le bilan ne se ferme plus.', 'Ouvrez la purge à 30 % : moins d\'inerte, mais de l\'hydrogène perdu.'],
    ['benzene', 'cyclohexane', 'h2', 'ch4'], ['hydrogenation'], [
      ['Fb', 'feed', 'Benzène', 0, 0, { T: 300, P: 2e6, flows: { benzene: 1 } }], ['Fh', 'feed', 'Hydrogène (2 % CH4)', 0, 170, { T: 300, P: 2e6, flows: { h2: 3.2, ch4: 0.065 } }],
      ['M1', 'mixer', 'M-101', 230, 90], ['R1', 'cstr', 'R-101', 430, 94, { V: 2.5, P: 2e6, mode: 'isotherme', Tset: 480, phase: 'G', wCat: 800, Tmax: 540 }],
      ['B1', 'flash_vl', 'B-101', 690, 94, { mode: 'TP', T: 308, P: 1.9e6, D: 0.5, Hb: 2 }], ['P1', 'splitter', 'Purge', 920, -60, { purge: 0.05 }], ['K1', 'pump_compressor', 'K-101', 640, -250, { Pout: 2e6, eta: 0.75 }],
      ['pg', 'product', 'Gaz de purge', 1160, -20], ['pc', 'product', 'Cyclohexane', 960, 210],
    ], ['Fb.out>M1.in1', 'Fh.out>M1.in2', 'M1.out>R1.in', 'R1.out>B1.in', 'B1.vap>P1.in', 'B1.liq>pc.in', 'P1.out1>K1.in', 'P1.out2>pg.in', 'K1.out>M1.in3']),

  preset('polymerisation', 8, 'Polymérisation semi-continue du styrène', 'Dosage du monomère, accumulation et emballement thermique.',
    ['Simulez une panne de refroidissement à 2 h : le monomère accumulé réagit et la cuve s\'emballe.', 'Abaissez le fluide caloporteur de 95 à 60 °C : le lot paraît plus sûr, mais le monomère s\'accumule et la MTSR grimpe.', 'Lancez la dynamique pour suivre le lot en direct.'],
    ['styrene', 'polystyrene', 'amorceur', 'residu_amorceur', 'toluene'], ['polymerisation_styrene', 'decomposition_amorceur'], [
      ['c', 'feed', 'Pied de cuve (toluène)', 0, 0, { T: 368.15, flows: { toluene: 0.3 }, phase: 'L' }], ['d', 'feed', 'Styrène et amorceur', 0, 200, { T: 298.15, flows: { styrene: 0.5, amorceur: 0.006 }, phase: 'L' }],
      ['R1', 'semi_batch', 'R-801', 320, 90, { V: 2.5, tDose: 14400, tHold: 7200, Tc: 368.15, UA: 4000, Tmax: 423.15 }], ['s', 'product', 'Polymère en solution', 660, 90],
    ], ['c.out>R1.charge', 'd.out>R1.dose', 'R1.out>s.in']),

  preset('litfixe', 9, 'Lit fixe catalytique : migration du point chaud', 'Méthanation dans un réacteur multitubulaire refroidi.',
    ['Portez le catalyseur désactivé à 30 % : le point chaud migre vers la sortie.', 'Baissez le coefficient U de 120 à 60 : le point chaud devient plus intense.', 'Lancez la dynamique : la désactivation (accélérée) déplace le point chaud en direct.'],
    ['co', 'h2', 'n2', 'ch4', 'eau'], ['methanation'], [
      ['F', 'feed', 'Gaz de synthèse', 0, 90, { T: 520, P: 1e6, flows: { co: 0.35, h2: 6, n2: 5.5 } }], ['R1', 'fixed_bed', 'R-901', 300, 90, { L: 3, D: 0.03, nt: 60, Tc: 520, U: 120, kd: 1e-3, Tmax: 730 }], ['s', 'product', 'Gaz méthané', 640, 90],
    ], ['F.out>R1.in', 'R1.out>s.in']),
];
