/** Curseur piloté par l'index, posé sur la vue 3D */
import { useHands } from '../../jarvis/handStore';

export function HandCursor() {
  const c = useHands((s) => s.cursor);
  return c && <i className={`hcursor ${c.target ? 'on' : ''}`} style={{ left: `${50 * (1 + c.x)}%`, top: `${50 * (1 - c.y)}%` }} />;
}
