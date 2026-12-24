/** Alerte proactive : un fait chiffré, un accès à la 3D et, si le moteur en a trouvé une, une correction à valider. */
import { Eye, OctagonAlert, TriangleAlert, X } from 'lucide-react';
import { applyFix, dismissNotice } from '../../jarvis/watch';
import { useJarvis } from '../../jarvis/store';
import { useApp } from '../../store';
import { useScene } from '../../store/scene';

export function AlertToast() {
  const n = useJarvis((s) => s.notice), name = useApp((s) => s.fs.nodes.find((x) => x.id === n?.signal.unitId)?.name);
  if (!n) return null;
  const { signal: s, fix } = n, Icon = s.level === 'critique' ? OctagonAlert : TriangleAlert;
  return (
    <section className={`jalert ${s.level}`} role={s.level === 'critique' ? 'alert' : 'status'}>
      <header><Icon size={16} /><b>{name ?? 'Procédé'}</b><span className="grow" /><button type="button" className="icon" aria-label="Ignorer l'alerte" title="Ignorer" onClick={dismissNotice}><X size={15} /></button></header>
      <p>{s.message}</p>
      {n.searching && <p className="soft">Recherche d'une correction par le calcul…</p>}
      {fix && <p className="soft">{fix.effect}</p>}
      <div className="jask">{fix && <button type="button" className="yes" onClick={() => void applyFix()}>{fix.label}</button>}{s.unitId && <button type="button" onClick={() => useScene.getState().focusOn(s.unitId)}><Eye size={14} />Voir en 3D</button>}</div>
    </section>
  );
}
