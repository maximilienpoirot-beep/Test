# Thalpy, simulateur de procédés 3D

Application web (Vite + React + TypeScript strict) : schéma de procédé 2D et usine 3D pilotés par un moteur de calcul.
Le dépôt héberge aussi deux pages indépendantes, **à ne pas modifier** pour le simulateur : l'app météo (`index.html`, `css/`, `js/`, `vendor/`, servie par GitHub Pages depuis la racine) et `bulleville/`.

## Commandes
- `npm run dev` : serveur de développement, page `/simulateur/`
- `npm test` : tests Vitest du moteur
- `npm run build` : `tsc --noEmit` puis build dans `dist/`
- `npm run preview` : sert `dist/` avec le proxy du copilote ; `npm start` : même chose sans Vite (`node server/jarvisProxy.ts`, port 4180)

## Architecture : trois couches découplées
1. `src/engine/` : calcul pur TypeScript. **Aucun import React, Three ou store.** Exécuté dans un Web Worker (`worker.ts`).
2. `src/store/`, `src/components/`, `src/ui/` : état Zustand, PFD, inspecteur, courbes. Conversion des unités dans `src/ui/units.ts` uniquement (aussi utilisé par `src/jarvis/`).
3. `src/scene3d/` : scène React Three Fiber. Lit `SimulationResult`, ne calcule aucune physique.

- `solverSteady.ts` : séquentiel-modulaire avec déchirure (Wegstein). `solverDynamic.ts` : mêmes unités, celles qui ont un `dynamic` sont intégrées, les autres quasi stationnaires. `rtd.ts` : DTS à partir des réseaux `UnitModel.rtd`.
- Ajouter un équipement : type dans `schema.ts`, modèle dans `units/` et `units/index.ts`, ancrages dans `scene3d/geometry.ts`, rendu dans `scene3d/units/`. `layout.test.ts` vérifie la cohérence des ports.
- Scénarios dans `presets/index.ts` : chaque piste « à essayer » doit être vérifiée dans `suggestions.test.ts`.

## Atelier de création
- `src/atelier/` : logique pure, sans React ni store. `build.ts` (ajouter, insérer, relier, ranger), `templates.ts` (modèles de départ), `advice.ts` (conseils et état des 4 étapes). `templates.test.ts` : tout modèle proposé converge avec chaque réaction de la bibliothèque. Un modèle qui ne convient pas est refusé avec sa raison (`blocked`).
- `components/atelier/` : `Guide` (à la place de l'inspecteur si rien n'est sélectionné sur un procédé personnel), `ActionBar` (actions au doigt), `ProjectsDialog`. État dans `store/atelier.ts`.
- `store/projects.ts` : projets enregistrés à chaque modification dans `localStorage`, et sur le compte Claude quand la page est hébergée sur claude.ai. La version la plus récente gagne ; une suppression laisse une trace pour ne pas revenir d'un autre appareil. `undo` restaure aussi le projet ouvert : ne jamais écrire un procédé dans un autre projet.
- `store/cloud.ts` : seul accès aux services de claude.ai (`db`, `user`, `downloads`), à déclarer sur la page. Ailleurs ils sont absents et tout reste local. Tout export de fichier passe par `saveFile` : `<a download>` est refusé sur cette page.

## Outils d'étude (bouton « Étudier »)
- `src/study/` : logique pure. `params.ts` (réglages : lecture, bornes, écriture ; réexporté par `src/jarvis/params.ts`), `outputs.ts` (grandeurs suivies), `sweep.ts` (balayage, recherche d'objectif, zones d'alerte), `compare.ts` (écarts entre deux versions). Chaque point est un calcul complet du moteur sur une copie, en régime permanent.
- Un calcul non abouti (`usable`) ne donne aucun chiffre : la courbe est coupée. Un saut n'est jamais annoncé comme solution. Un réglage entier (`WHOLE` dans `params.ts`, à compléter pour un nouveau comptage) donne les deux valeurs qui encadrent l'objectif.
- `store/study.ts` : `signature` détecte ce qui périme une courbe ; `prepare` remplit la fenêtre sans l'ouvrir (utilisé par `src/jarvis/studyTools.ts`). Les versions retenues ne durent que la session et ne se remettent que dans leur procédé d'origine.
- Une courbe par grandeur, jamais deux axes verticaux.

## Copilote Gibbs
Nom affiché : Gibbs. Le code, la route `/api/jarvis` et les variables `JARVIS_*` gardent l'ancien nom de travail, qui ne doit jamais apparaître à l'écran.
Couche optionnelle au-dessus du store : la supprimer ne doit rien casser. Sans clé, sans micro, sans webcam et hors ligne, le simulateur reste complet.
- `src/jarvis/tools.ts` : seul point d'action, appelé par le parseur local comme par l'IA. Schémas dans `toolSchemas.ts` (Zod, partagés avec le proxy). Un écart de plus de 50 % à la valeur nominale demande une confirmation.
- `localParser.ts` d'abord, `llmClient.ts` ensuite si le proxy a une clé (5 tours au plus). `numbers.ts` signale tout chiffre absent des résultats d'outils ; il n'est jamais lu à voix haute.
- `proactiveMonitor.ts` : signaux, hystérésis, délai de 25 s, une alerte à la fois. `corrections.ts` essaie chaque correction dans le moteur sur une copie et ne propose que celle qui lève l'alerte. Rien n'est appliqué sans clic.
- `voiceIO.ts` : interfaces `SpeechInput` et `TtsProvider`, à implémenter pour un autre moteur vocal.
- `gestures.ts` (logique pure, testée), `handGestures.ts` (caméra, chargé au clic). Aucune image ne quitte le navigateur.
- `src/scene3d/hologram/` : mode hologramme. Halos natifs : `postprocessing` n'accepte pas la version de three installée.
- `@mediapipe/tasks-vision` est figé en 0.10.35 : les versions 1.x contrôlées envoient des statistiques d'usage à Google. Ne pas mettre à jour sans vérifier ce point.
- `host.ts` : particularités de Safari et de la page hébergée sur claude.ai (iPad). Pour cette page, compiler avec `VITE_HAND_MODEL_URL=./assets/hand_landmarker.task` et joindre le modèle : les autres sites y sont bloqués.
- Raccourcis : `H` hologramme, `V` maintenu pour parler, `Échap` arrête voix et caméra.

Variables de `.env` (voir `.env.example`), lues par `server/jarvisProxy.ts` uniquement. Jamais de préfixe `VITE_` pour un secret : il le mettrait dans le bundle.
- `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` : nécessaires toutes les deux pour l'IA ; `ANTHROPIC_EFFORT` : optionnel
- `JARVIS_FALLBACKS=off`, `JARVIS_RATE_PER_MIN`, `JARVIS_HOSTS`, `PORT`, `HOST` : optionnels

## Règles
- Tout chiffre annoncé par le copilote vient d'un appel d'outil exécuté sur le moteur.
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
