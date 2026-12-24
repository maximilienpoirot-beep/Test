/** Orbe : un clic ouvre la console, un appui maintenu écoute. L'anneau suit le niveau du micro. */
import { useEffect, useRef } from 'react';
import { useJarvis } from '../../jarvis/store';
import { micLevel, startListening, stopListening } from '../../jarvis/voice';

const HOLD = 260;
export function Orb() {
  const open = useJarvis((s) => s.open), busy = useJarvis((s) => s.busy), listening = useJarvis((s) => s.listening), speaking = useJarvis((s) => s.speaking), ring = useRef<HTMLSpanElement>(null), timer = useRef<ReturnType<typeof setTimeout>>(undefined), held = useRef(false);
  useEffect(() => {
    const el = ring.current;
    if (!listening || !el) return;
    let id = 0, v = 0;
    const draw = () => { v += (micLevel() - v) * 0.35; el.style.transform = `scale(${1 + 0.7 * v})`; id = requestAnimationFrame(draw); };
    draw();
    return () => { cancelAnimationFrame(id); el.style.transform = ''; };
  }, [listening]);
  const release = () => { clearTimeout(timer.current); if (held.current) stopListening(); };
  return (
    <button type="button" className={`orb ${listening ? 'listening' : busy ? 'busy' : speaking ? 'speaking' : ''}`} aria-expanded={open} aria-label={listening ? 'Écoute en cours' : 'Copilote J.A.R.V.I.S.'} title="Clic : ouvrir le copilote. Appui maintenu, ou touche V : parler."
      onPointerDown={(e) => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); held.current = false; timer.current = setTimeout(() => { held.current = true; startListening(); }, HOLD); }}
      onPointerUp={release} onPointerCancel={release} onContextMenu={(e) => e.preventDefault()}
      onClick={() => { if (!held.current) useJarvis.getState().setOpen(!open); held.current = false; }}><span ref={ring} /><i /></button>
  );
}
