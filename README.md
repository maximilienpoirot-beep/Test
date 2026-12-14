# Météo vivante 🌦️

Une application météo complète, en ligne sur **https://maximilienpoirot-beep.github.io/Test/**.

Site statique (HTML, CSS, JavaScript), sans étape de compilation, alimenté par des API gratuites et sans clé.

## Fonctionnalités

- **Ciel animé** selon la météo et l'heure : soleil et rayons, nuit étoilée avec étoiles filantes, nuages qui dérivent avec le vent, pluie avec éclaboussures, neige, brouillard, orage avec éclairs, lumière dorée au lever et au coucher du soleil
- **Conditions actuelles** avec un résumé en français (« Pluie probable vers 17h… ») et la pluie prévue dans les 2 prochaines heures, par tranches de 15 minutes
- **Heure par heure** sur 24 h, avec le lever et le coucher du soleil
- **Tuiles détaillées** : vent (boussole et échelle de Beaufort), course du soleil, indice UV, qualité de l'air (indice européen, PM2.5, PM10, NO₂, O₃), humidité et point de rosée, pression et tendance, visibilité, phase de la Lune, pollens
- **Graphiques interactifs sur 48 h** : température et ressenti, risque de pluie (nuits ombrées)
- **Prévisions sur 10 jours** avec des barres de températures colorées
- **Radar de pluie animé** sur une carte
- **Conseils du jour** : parapluie, crème solaire, tenue, meilleur moment pour sortir…
- Recherche avec suggestions, géolocalisation, **favoris** avec leur température, °C/°F, lien de partage
- **Installable** sur l'écran d'accueil du téléphone (PWA) et utilisable hors ligne avec les dernières données
- Menu « Aperçu des ambiances » pour voir toutes les animations du ciel

## Structure

| Fichier | Rôle |
|---|---|
| `index.html` | Structure de la page |
| `css/style.css` | Styles (cartes en verre dépoli, adaptation mobile) |
| `js/app.js` | Données, rendu, recherche, favoris, carte |
| `js/sky.js` | Animation du ciel (canvas) |
| `js/charts.js` | Graphiques SVG |
| `sw.js`, `manifest.webmanifest`, `icons/` | Application installable et mode hors ligne |
| `vendor/leaflet/` | Bibliothèque de carte [Leaflet](https://leafletjs.com/) 1.9.4 |

## Sources des données

[Open-Meteo](https://open-meteo.com/) (prévisions, qualité de l'air, pollens, recherche de villes) ·
[RainViewer](https://www.rainviewer.com/) (radar) · [OpenStreetMap](https://www.openstreetmap.org/copyright) et [CARTO](https://carto.com/) (fond de carte) ·
[BigDataCloud](https://www.bigdatacloud.com/) (nom du lieu à partir de la position)

## Lancer en local

Les modules JavaScript ne fonctionnent pas en ouvrant directement le fichier : il faut un petit serveur.

```sh
python3 -m http.server 8000
# puis ouvrir http://localhost:8000
```

## Terrassement 🚜

Un jeu de chantier dans `terrassement/index.html` (un seul fichier, sans dépendance) : en vue isométrique, on pilote une pelleteuse, un bulldozer et une niveleuse pour remodeler un terrain en blocs.
Six chantiers à objectifs (plateforme de maison, rampe pour camions, canal d'irrigation, terrain de sport, bassin d'orage, grand chantier) plus un terrain libre.
Chaque chantier se joue contre un budget : la terre creusée part en stock, la terre manquante s'achète et le surplus s'évacue, le tout noté de 1 à 3 étoiles.

## Terrassement 3D 🏗️

La version 3D, dans `terrassement-3d/index.html` (avec [three.js](https://threejs.org/) r128 chargé depuis cdnjs) : on conduit soi-même un bulldozer, une pelleteuse et un camion-benne sur un terrain déformable.
La lame pousse la terre (levée, à niveau, qui creuse, ou guidée par GPS), la pelleteuse charge le camion, la benne déverse, et un ruisseau simulé coule selon le relief.
Trois chantiers (plateforme, rampe pour le camion, détournement du ruisseau) et un terrain libre. Clavier (ZQSD/WASD) ou joystick tactile.
Rendu low-poly : ciel avec nuages, herbe, fleurs et buissons qui disparaissent sous les engins, couches de sol (terre, argile, roche), traces de chenilles, chenilles animées, vérins hydrauliques, poussière, mottes et fumée, eau colorée selon la profondeur, mini-carte et réglage de qualité (haute / éco).
