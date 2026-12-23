/** État d'affichage de la scène 3D (mode, HUD, cadrage demandé). N'influence jamais le calcul. */
import { create } from 'zustand';
import { useApp } from './index';

const KEY = 'simulateur-procedes:scene';
export interface FocusRequest { id: string | null; /** Change à chaque demande, même répétée sur le même équipement */ n: number }
interface SceneState {
  holo: boolean;
  hud: boolean;
  hovered: string | null;
  focus: FocusRequest | null;
  setHolo: (on?: boolean) => boolean;
  setHud: (on: boolean) => void;
  setHovered: (id: string | null) => void;
  /** Sélectionne l'équipement et y amène la caméra ; null : vue d'ensemble */
  focusOn: (id: string | null) => void;
}
interface Saved { holo?: boolean; hud?: boolean }
function saved(): Saved { try { const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } }
const keep = (s: Saved) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* stockage indisponible */ } };
/** La vue 3D doit être visible pour montrer l'effet demandé */
const reveal = () => { if (useApp.getState().view === 'pfd') useApp.getState().setView('scinde'); };

let count = 0;
export const useScene = create<SceneState>()((set, get) => ({
  holo: saved().holo === true, hud: saved().hud !== false, hovered: null, focus: null,
  setHolo: (on) => { const holo = on ?? !get().holo; set({ holo }); keep({ holo, hud: get().hud }); if (holo) reveal(); return holo; },
  setHud: (hud) => { set({ hud }); keep({ holo: get().holo, hud }); },
  setHovered: (hovered) => { if (get().hovered !== hovered) set({ hovered }); },
  focusOn: (id) => { reveal(); if (id) useApp.getState().select({ kind: 'node', id }); set({ focus: { id, n: ++count } }); },
}));
