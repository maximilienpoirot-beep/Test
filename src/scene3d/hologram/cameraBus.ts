/** Accès à la caméra depuis l'extérieur du Canvas (raccourcis, gestes). Nul tant que la vue 3D n'est pas affichée. */
export interface CameraApi {
  stop: () => void;
  overview: () => void;
  /** Angles en radians */
  rotate: (azimuth: number, polar: number) => void;
  /** Fraction de la distance actuelle : positif = rapproche */
  dolly: (fraction: number) => void;
  /** Équipement visé, coordonnées écran normalisées de -1 à 1 */
  pick: (x: number, y: number) => string | null;
}
let api: CameraApi | null = null;
export const setCamera = (a: CameraApi | null) => { api = a; };
export const camera = () => api;
