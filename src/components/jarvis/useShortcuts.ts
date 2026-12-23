/** Raccourcis globaux : H hologramme, Échap arrêt de la caméra. Ignorés pendant une saisie. */
import { useEffect } from 'react';
import { camera } from '../../scene3d/hologram/cameraBus';
import { useScene } from '../../store/scene';

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));
export function useShortcuts() {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Escape') camera()?.stop();
      if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (e.key.toLowerCase() === 'h') useScene.getState().setHolo();
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, []);
}
