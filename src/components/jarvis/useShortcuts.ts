/** Raccourcis globaux : H hologramme, V maintenu pour parler, Échap arrêt de la voix et de la caméra. H et V sont ignorés pendant une saisie. */
import { useEffect } from 'react';
import { camera } from '../../scene3d/hologram/cameraBus';
import { cancelListening, startListening, stopListening, stopSpeaking } from '../../jarvis/voice';
import { useScene } from '../../store/scene';

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));
export function useShortcuts() {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { camera()?.stop(); stopSpeaking(); cancelListening(); }
      if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (e.key.toLowerCase() === 'h') useScene.getState().setHolo();
      if (e.key.toLowerCase() === 'v') startListening();
    };
    const up = (e: KeyboardEvent) => { if (e.key.toLowerCase() === 'v') stopListening(); };
    window.addEventListener('keydown', down); window.addEventListener('keyup', up); window.addEventListener('blur', stopListening);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', stopListening); };
  }, []);
}
