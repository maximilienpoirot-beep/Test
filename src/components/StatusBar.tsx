import { useState } from 'react';
import { ChevronUp } from 'lucide-react';
import { useApp } from '../store';
import { Player } from './Player';
import { fmt } from '../ui/units';

const RANK = { critique: 0, attention: 1, info: 2 } as const;
export function StatusBar() {
  const r = useApp((s) => s.result), busy = useApp((s) => s.busy), err = useApp((s) => s.engineError), select = useApp((s) => s.select), fs = useApp((s) => s.fs), [open, setOpen] = useState(false);
  const alerts = [...(r?.alerts ?? [])].sort((a, b) => RANK[a.level] - RANK[b.level]), crit = alerts.filter((a) => a.level === 'critique').length, warn = alerts.filter((a) => a.level === 'attention').length;
  const bad = (v: number) => (v < 1e-6 ? 'ok' : 'ko');
  return (
    <div className="status">
      {open && alerts.length > 0 && <ul className="alert-list">{alerts.map((a, i) => <li key={i}><button type="button" onClick={() => { if (a.nodeId) select({ kind: 'node', id: a.nodeId }); }}><span className={`lvl ${a.level}`}>{a.level}</span><b>{fs.nodes.find((n) => n.id === a.nodeId)?.name ?? 'Procédé'}</b>{a.message}</button></li>)}</ul>}
      <div className="bar">
        <Player />
        <span className={err || (r && !r.converged) ? 'ko' : 'ok'} role="status">{err ? `Erreur du moteur : ${err}` : busy ? 'Calcul…' : !r ? 'En attente' : r.time !== undefined ? (r.converged ? 'Bilans à cet instant' : 'Boucle en transitoire') : r.converged ? (r.cycles.length ? `Convergé en ${r.iterations} itérations` : 'Calcul direct, sans recyclage') : 'Non convergé'}</span>
        {r && <><span className={bad(r.balance.errM)}>Écart matière <b>{fmt(r.balance.errM)}</b></span><span className={bad(r.balance.errH)}>Écart énergie <b>{fmt(r.balance.errH)}</b></span></>}
        <button type="button" className="alerts" disabled={!alerts.length} aria-expanded={open} onClick={() => setOpen(!open)}>
          {!alerts.length ? 'Aucune alerte' : <>{crit > 0 && <span className="lvl critique">{crit} critique{crit > 1 ? 's' : ''}</span>}{warn > 0 && <span className="lvl attention">{warn} attention</span>}{!crit && !warn && `${alerts.length} information${alerts.length > 1 ? 's' : ''}`}<ChevronUp size={14} style={{ transform: open ? 'rotate(180deg)' : undefined }} /></>}
        </button>
      </div>
    </div>
  );
}
