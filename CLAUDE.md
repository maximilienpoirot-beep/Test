# Simulateur de procédés 3D

Application web (Vite + React + TypeScript strict) : schéma de procédé 2D et usine 3D pilotés par un moteur de calcul.
Le dépôt héberge aussi deux pages indépendantes, **à ne pas modifier** pour le simulateur : l'app météo (`index.html`, `css/`, `js/`, `vendor/`, servie par GitHub Pages depuis la racine) et `bulleville/`.

## Commandes
- `npm run dev` : serveur de développement, page `/simulateur/`
- `npm test` : tests Vitest du moteur
- `npm run build` : `tsc --noEmit` puis build dans `dist/`

## Architecture : trois couches découplées
1. `src/engine/` : calcul pur TypeScript. **Aucun import React, Three ou store.** Exécuté dans un Web Worker (`worker.ts`).
2. `src/store/`, `src/components/`, `src/ui/` : état Zustand, PFD, inspecteur, courbes. Seule couche qui convertit les unités (`src/ui/units.ts`).
3. `src/scene3d/` : scène React Three Fiber. Lit `SimulationResult`, ne calcule aucune physique.

- `solverSteady.ts` : séquentiel-modulaire avec déchirure (Wegstein). `solverDynamic.ts` : mêmes unités, celles qui ont un `dynamic` sont intégrées, les autres quasi stationnaires. `rtd.ts` : DTS à partir des réseaux `UnitModel.rtd`.
- Ajouter un équipement : type dans `schema.ts`, modèle dans `units/` et `units/index.ts`, ancrages dans `scene3d/geometry.ts`, rendu dans `scene3d/units/`. `layout.test.ts` vérifie la cohérence des ports.
- Scénarios dans `presets/index.ts` : chaque piste « à essayer » doit être vérifiée dans `suggestions.test.ts`.

## Règles
- SI pur dans le moteur : K, Pa, mol/s, J, m³, kg, s. °C, bar, kmol/h… uniquement dans l'UI.
- Aucune valeur visuelle inventée : couleur, niveau, bulles, vitesse et halo viennent de `UnitVisual` ou des courants.
- Zéro `any`. Import JSON validé par `FlowsheetSchema` (Zod).
- Chaque opération unitaire est un `UnitModel` dans `src/engine/units/`, enregistré dans `units/index.ts`, avec `assumptions` explicites (affichées dans l'inspecteur). Ne jamais présenter un modèle simplifié comme rigoureux.
- Fichiers < 400 lignes si possible. Interface en français.

## Conventions scientifiques (cours ENSIC)
- `r_i = ν_i · r` : la vitesse est celle de l'avancement. Pour 4A = B + 6C avec r = k·C_A, A disparaît à 4·k·C_A.
- Enthalpies référencées à 298,15 K : liquide pour les condensables, gaz pour les permanents. `dHr` est donné dans cet état. La chaleur de réaction est un terme source explicite (`Qr`).
- Bilan : `H_in + Q + W + Qr = H_out + accumulation`, Q et W reçus par le système. `solverSteady` le recalcule pour chaque unité, indépendamment du modèle.
- Filtration : `t/V = μαW/(2S²ΔP)·V + μRs/(SΔP)`. Engorgement : Fair (plateaux), GPDC (garnissage).
- `docs/cours/` (polycopiés, annales) est exclu de Git : citer le nom du fichier source dans les tests, ne jamais y copier le document.
