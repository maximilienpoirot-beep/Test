/** État des gestes. Séparé du module caméra, qui n'est téléchargé qu'à l'activation. */
import { create } from 'zustand';
import type { Gesture, Pt } from './gestures';

interface HandState {
  status: 'arrêt' | 'chargement' | 'actif' | 'erreur';
  message: string;
  gesture: Gesture;
  /** Curseur dans la vue 3D, de -1 à 1 */
  cursor: { x: number; y: number; target: string | null } | null;
}
const IDLE: HandState = { status: 'arrêt', message: '', gesture: 'aucun', cursor: null };
export const useHands = create<HandState>()(() => IDLE);
type Module = typeof import('./handGestures');
let mod: Module | null = null, turn = 0;

/** À n'appeler que sur un clic explicite : télécharge le module, puis demande la caméra */
export async function enableHands(video: HTMLVideoElement, draw: (p: Pt[] | null) => void): Promise<void> {
  const me = ++turn;
  useHands.setState({ ...IDLE, status: 'chargement', message: 'Chargement de la détection de main…' });
  try { mod ??= await import('./handGestures'); } catch { if (me === turn) useHands.setState({ status: 'erreur', message: 'Le module de gestes n\'a pas pu être chargé. Le reste du simulateur fonctionne normalement.' }); return; }
  if (me === turn) await mod.start(video, draw);
}
export function disableHands() { turn++; mod?.stop(); useHands.setState(IDLE); }
