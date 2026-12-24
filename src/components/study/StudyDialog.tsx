import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { useApp } from '../../store';
import { targetOf, useStudy, type StudyTab } from '../../store/study';
import { CompareTab } from './CompareTab';
import { SeekTab } from './SeekTab';
import { SweepTab } from './SweepTab';
import './study.css';

const TABS: [StudyTab, string][] = [['varier', 'Faire varier'], ['objectif', 'Atteindre un objectif'], ['comparer', 'Comparer']];
export function StudyDialog() {
  const { open, tab, base, nodeId, key, error, close, setTab, refresh } = useStudy(), fs = useApp((s) => s.fs), notice = useApp((s) => s.notice), ref = useRef<HTMLDialogElement>(null), t = targetOf(fs, nodeId, key);
  useEffect(() => { const d = ref.current; if (open && !d?.open) d?.showModal(); if (!open && d?.open) d.close(); }, [open]);
  useEffect(() => { if (open) void refresh(); }, [open, fs, refresh]);
  return (
    <dialog ref={ref} className="chem study" onClose={close} aria-label="Étudier le procédé">
      {open && <>
        <header><h2>Étudier</h2>
          <div className="tabs" role="tablist">{TABS.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}</div>
          <button type="button" className="icon" aria-label="Fermer" onClick={close}><X size={18} /></button></header>
        {error && <p className="note critique">{error}</p>}
        {tab === 'comparer' ? <CompareTab fs={fs} /> : !t || !base ? <p className="study-empty muted">{base ? 'Ajoutez d\'abord des équipements au schéma : il n\'y a rien à étudier pour l\'instant.' : 'Calcul du procédé…'}</p> : tab === 'varier' ? <SweepTab fs={fs} t={t} /> : <SeekTab fs={fs} t={t} />}
        <footer>{notice ? <span className={notice.error ? 'said bad' : 'said'} role="status">{notice.text}</span> : 'Calculs en régime permanent, sur une copie. Rien ne change dans votre procédé sans votre accord.'}</footer>
      </>}
    </dialog>
  );
}
