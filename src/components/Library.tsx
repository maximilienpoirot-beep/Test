import { UNIT_MODELS } from '../engine/units';
import type { Category } from '../engine/units/base';
import { useApp } from '../store';
import { Glyph } from './Glyph';
import { DND } from './pfd/Pfd';

const CATS: Category[] = ['Réaction', 'Échange', 'Séparation', 'Boucles & Utilitaires'];
export function Library() {
  const add = useApp((s) => s.addNode);
  const place = () => { const ns = useApp.getState().fs.nodes; return ns.length ? { x: Math.min(...ns.map((n) => n.position.x)), y: Math.max(...ns.map((n) => n.position.y)) + 170 } : { x: 0, y: 0 }; };
  return (
    <nav className="library" aria-label="Bibliothèque d'équipements">
      {CATS.map((c) => (
        <details key={c} open><summary>{c}</summary>
          <div>{UNIT_MODELS.filter((u) => u.category === c).map((u) => (
            <button key={u.type} type="button" draggable title={`${u.description}. Glissez sur le schéma ou cliquez.`} onDragStart={(e) => { e.dataTransfer.setData(DND, u.type); e.dataTransfer.effectAllowed = 'copy'; }}
              onClick={() => { const p = place(); add(u.type, p.x, p.y); }}><Glyph type={u.type} size={26} />{u.label}</button>
          ))}</div>
        </details>
      ))}
    </nav>
  );
}
