/** Miniature miroir : image de la caméra, 21 repères et geste reconnu. Déplaçable et réductible. */
import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { GESTURE_LABEL, type Pt } from '../../jarvis/gestures';
import { disableHands, enableHands, useHands } from '../../jarvis/handStore';
import { useApp } from '../../store';

const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
function paint(c: HTMLCanvasElement | null, p: Pt[] | null) {
  const g = c?.getContext('2d');
  if (!c || !g) return;
  g.clearRect(0, 0, c.width, c.height);
  if (!p) return;
  const at = (q: Pt) => [q.x * c.width, q.y * c.height] as const;
  g.strokeStyle = '#22d3ee'; g.lineWidth = 3; g.beginPath(); for (const [a, b] of BONES) { g.moveTo(...at(p[a])); g.lineTo(...at(p[b])); } g.stroke();
  g.fillStyle = '#fff'; for (const q of p) { g.beginPath(); g.arc(...at(q), 4, 0, 7); g.fill(); }
}

export function HandPanel({ onClose }: { onClose: () => void }) {
  const { status, message, gesture } = useHands(), flat = useApp((s) => s.view === 'pfd'), video = useRef<HTMLVideoElement>(null), canvas = useRef<HTMLCanvasElement>(null), grab = useRef<Pt | null>(null), [pos, setPos] = useState({ x: 0, y: 0 }), [min, setMin] = useState(false);
  const start = () => { if (video.current) void enableHands(video.current, (p) => paint(canvas.current, p)); };
  useEffect(() => { start(); return disableHands; }, []);
  return (
    <section className={`hand ${min ? 'min' : ''}`} aria-label="Gestes webcam" style={{ transform: `translate(${pos.x}px, ${pos.y}px)` }}>
      <header onPointerDown={(e) => { if ((e.target as Element).closest('button')) return; e.currentTarget.setPointerCapture(e.pointerId); grab.current = { x: e.clientX - pos.x, y: e.clientY - pos.y }; }}
        onPointerMove={(e) => { const g = grab.current; if (g) setPos({ x: e.clientX - g.x, y: e.clientY - g.y }); }} onPointerUp={() => { grab.current = null; }} onPointerCancel={() => { grab.current = null; }}>
        <b>{status === 'actif' ? GESTURE_LABEL[gesture] : 'Gestes'}</b><span className="grow" />
        <button type="button" className="icon" aria-label={min ? 'Afficher l\'image' : 'Masquer l\'image'} aria-expanded={!min} onClick={() => setMin(!min)}>{min ? <ChevronUp size={15} /> : <ChevronDown size={15} />}</button>
        <button type="button" className="icon" aria-label="Désactiver les gestes et couper la caméra" title="Désactiver les gestes" onClick={onClose}><X size={15} /></button>
      </header>
      <div className="hview" hidden={status === 'erreur'}><video ref={video} muted playsInline /><canvas ref={canvas} width={640} height={480} /></div>
      {status !== 'actif' && <p role="status">{message}</p>}
      {status === 'erreur' && <p><button type="button" onClick={start}>Réessayer</button></p>}
      {status === 'actif' && !min && <p>{flat ? 'Affichez l\'usine 3D pour utiliser les gestes.' : 'Index : viser. Main ouverte : tourner. Pincer et monter ou descendre : zoomer. Poing : vue d\'ensemble.'}</p>}
    </section>
  );
}
