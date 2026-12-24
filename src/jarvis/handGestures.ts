/**
 * Caméra et détection de main (MediaPipe). Tout se passe dans le navigateur : aucune image n'est envoyée ni enregistrée.
 * Seul le modèle est téléchargé, puis gardé en cache. Chargé uniquement par `enableHands`.
 */
import type { HandLandmarker } from '@mediapipe/tasks-vision';
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url';
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_internal.js?url';
import { camera } from '../scene3d/hologram/cameraBus';
import { useScene } from '../store/scene';
import { refusal } from './host';
import { HandEngine, type HandAction, type Pt } from './gestures';
import { useHands } from './handStore';

/** `VITE_HAND_MODEL_URL` à la compilation : modèle servi avec la page, pour un hébergement qui bloque les autres sites */
const MODEL: string = import.meta.env.VITE_HAND_MODEL_URL || 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
/** Intervalle entre deux analyses : 25 par seconde suffisent et laissent du temps au rendu 3D */
const PERIOD = 40;
interface Run { stream: MediaStream | null; detector: HandLandmarker | null; raf: number; video: HTMLVideoElement; draw: (p: Pt[] | null) => void }
let run: Run | null = null;

class HandError extends Error {}
const CAMERA: Record<string, string> = { NotAllowedError: 'Caméra refusée. Autorisez-la dans le navigateur pour utiliser les gestes.', NotFoundError: 'Aucune caméra détectée.', NotReadableError: 'La caméra est déjà utilisée par une autre application.' };

async function openCamera(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw new HandError('Ce navigateur ne donne pas accès à la caméra (une page en https ou localhost est nécessaire).');
  try { return await navigator.mediaDevices.getUserMedia({ audio: false, video: { width: 640, height: 480, facingMode: 'user' } }); } catch (e) { const name = e instanceof Error ? e.name : ''; throw new HandError(name === 'NotAllowedError' ? refusal('Caméra', CAMERA[name]) : CAMERA[name] ?? 'La caméra n\'a pas pu démarrer.'); }
}
/** Le cache peut être interdit (page isolée, navigation privée) : la lecture de `caches` elle-même lève alors une erreur */
async function openCache(): Promise<Cache | undefined> { try { return await globalThis.caches?.open('simulateur-procedes:gestes'); } catch { return undefined; } }
async function loadModel(): Promise<Uint8Array> {
  const cache = await openCache(), kept = await cache?.match(MODEL);
  if (kept) return new Uint8Array(await kept.arrayBuffer());
  // Servi avec la page, le modèle est soumis au même accès qu'elle : la session doit suivre. Rien n'est transmis à un autre site.
  const own = new URL(MODEL, document.baseURI).origin === location.origin;
  const r = await fetch(MODEL, own ? {} : { credentials: 'omit', referrerPolicy: 'no-referrer' }).catch(() => null);
  if (!r) throw new HandError('Le modèle de détection de main n\'a pas pu être téléchargé : une connexion est nécessaire à la première activation.');
  if (!r.ok) throw new HandError(`Le modèle de détection de main a été refusé par le serveur (code ${r.status}). Rechargez la page, puis réessayez.`);
  await cache?.put(MODEL, r.clone()).catch(() => { /* cache plein ou interdit : le modèle sera téléchargé à nouveau */ });
  return new Uint8Array(await r.arrayBuffer());
}
async function createDetector(): Promise<HandLandmarker> {
  const [{ HandLandmarker }, model] = await Promise.all([import('@mediapipe/tasks-vision'), loadModel()]);
  const make = (delegate: 'GPU' | 'CPU') => HandLandmarker.createFromOptions({ wasmLoaderPath, wasmBinaryPath }, { baseOptions: { modelAssetBuffer: model.slice(), delegate }, runningMode: 'VIDEO', numHands: 1, minHandDetectionConfidence: 0.6, minHandPresenceConfidence: 0.6, minTrackingConfidence: 0.6 });
  return make('GPU').catch(() => make('CPU'));
}

function act(a: HandAction) {
  const c = camera();
  switch (a.kind) {
    case 'curseur': useHands.setState({ cursor: { x: a.x, y: a.y, target: a.target } }); useScene.getState().setHovered(a.target); break;
    case 'curseur-off': useHands.setState({ cursor: null }); useScene.getState().setHovered(null); break;
    case 'choix': useScene.getState().focusOn(a.id); break;
    case 'orbite': c?.rotate(a.azimuth, a.polar); break;
    case 'zoom': c?.dolly(a.fraction); break;
    case 'recentrage': useScene.getState().focusOn(null);
  }
}

function release(r: Run) {
  cancelAnimationFrame(r.raf);
  r.stream?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
  // Une nouvelle activation a pu reprendre la même balise vidéo entre-temps
  if (r.video.srcObject === r.stream) { r.video.srcObject = null; r.draw(null); }
  try { r.detector?.close(); } catch { /* déjà fermé */ }
  if (useHands.getState().cursor) act({ kind: 'curseur-off' });
}
export function stop() { const r = run; run = null; if (r) release(r); }
function fail(r: Run, e: unknown) {
  if (run !== r) return;
  stop();
  useHands.setState({ status: 'erreur', gesture: 'aucun', message: e instanceof HandError ? e.message : 'La détection de main n\'a pas pu démarrer sur cet appareil. Le reste du simulateur fonctionne normalement.' });
}

export async function start(video: HTMLVideoElement, draw: (p: Pt[] | null) => void): Promise<void> {
  stop();
  const r: Run = run = { stream: null, detector: null, raf: 0, video, draw };
  // L'utilisateur a pu désactiver les gestes pendant une attente : tout ce qui arrive ensuite est refermé
  const alive = () => run === r;
  try {
    r.stream = await openCamera();
    if (!alive()) { release(r); return; }
    r.stream.getTracks().forEach((t) => { t.onended = () => fail(r, new HandError('La caméra a été débranchée ou coupée.')); });
    video.srcObject = r.stream; await video.play();
    r.detector = await createDetector();
    if (!alive()) { release(r); return; }
  } catch (e) { if (alive()) fail(r, e); else release(r); return; }
  const engine = new HandEngine((x, y) => camera()?.pick(x, y) ?? null), detector = r.detector;
  let last = -Infinity, frame = -1;
  const loop = () => {
    if (!alive()) return;
    r.raf = requestAnimationFrame(loop);
    const now = performance.now();
    if (now - last < PERIOD || video.readyState < 2 || video.currentTime === frame) return;
    last = now; frame = video.currentTime;
    try {
      const q = detector.detectForVideo(video, now), aspect = video.videoWidth / video.videoHeight, hand = q.landmarks[0];
      // Miroir, puis x ramené à la même échelle que y et recentré sur 0,5
      engine.update(hand ? hand.map((p) => ({ x: 0.5 + (0.5 - p.x) * aspect, y: p.y })) : null, q.handedness[0]?.[0]?.score ?? 0, now).forEach(act);
      draw(hand ? hand.map((p) => ({ x: 1 - p.x, y: p.y })) : null);
      if (useHands.getState().gesture !== engine.gesture) useHands.setState({ gesture: engine.gesture });
    } catch (e) { fail(r, e); }
  };
  useHands.setState({ status: 'actif', message: '' });
  loop();
}
