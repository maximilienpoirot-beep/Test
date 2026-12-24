import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { useApp } from '../../store';
import { CompoundEditor } from './CompoundEditor';
import { ReactionEditor } from './ReactionEditor';

export function ChemistryDialog() {
  const open = useApp((s) => s.editor), setOpen = useApp((s) => s.setEditor), ref = useRef<HTMLDialogElement>(null), tab = useApp((s) => s.editorTab), setTab = (t: 'r' | 'c') => setOpen(true, t);
  useEffect(() => { const d = ref.current; if (open && !d?.open) d?.showModal(); if (!open && d?.open) d.close(); }, [open]);
  return (
    <dialog ref={ref} className="chem" onClose={() => setOpen(false)} aria-label="Composés et réactions">
      {open && <>
        <header><h2>Composés et réactions</h2>
          <div className="tabs" role="tablist"><button type="button" role="tab" aria-selected={tab === 'r'} onClick={() => setTab('r')}>Réactions</button><button type="button" role="tab" aria-selected={tab === 'c'} onClick={() => setTab('c')}>Composés</button></div>
          <button type="button" className="icon" aria-label="Fermer" onClick={() => setOpen(false)}><X size={18} /></button></header>
        {tab === 'r' ? <ReactionEditor /> : <CompoundEditor />}
        <footer>Les modifications s'appliquent immédiatement. Unités internes : mol, m³, s.</footer>
      </>}
    </dialog>
  );
}
