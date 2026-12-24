import { useEffect, useRef, useState } from 'react';
import { Copy, Download, FolderOpen, Plus, Trash2, X } from 'lucide-react';
import { useApp } from '../../store';
import { fileName, saveFile } from '../../store/cloud';
import { useProjects, type Entry } from '../../store/projects';

const date = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
function Row({ e, current }: { e: Entry; current: boolean }) {
  const { open, duplicate, remove, read } = useProjects.getState(), [sure, setSure] = useState(false);
  const file = async () => { const fs = read(e.id), err = fs ? await saveFile(fileName(e.name), JSON.stringify(fs, null, 2)) : 'Ce projet est illisible.'; if (err) useApp.getState().setNotice({ text: err, error: true }); };
  if (sure) return <li className="sure"><p>Supprimer « {e.name} » ? Il ne pourra pas être récupéré.</p><button type="button" className="btn danger" onClick={() => remove(e.id)}>Supprimer</button><button type="button" className="btn" onClick={() => setSure(false)}>Garder</button></li>;
  return (
    <li><button type="button" className="proj" onClick={() => open(e.id)}><FolderOpen size={18} /><span>{e.name}<small>{current ? 'Ouvert · ' : ''}{e.units} équipement{e.units > 1 ? 's' : ''} · {date.format(e.updated)}</small></span></button>
      <button type="button" className="icon" aria-label={`Dupliquer ${e.name}`} title="Dupliquer" onClick={() => duplicate(e.id)}><Copy size={17} /></button>
      <button type="button" className="icon" aria-label={`Exporter ${e.name}`} title="Exporter en fichier" onClick={() => void file()}><Download size={17} /></button>
      <button type="button" className="icon" aria-label={`Supprimer ${e.name}`} title="Supprimer" onClick={() => setSure(true)}><Trash2 size={17} /></button></li>
  );
}

export function ProjectsDialog() {
  const { dialog, list, place, full, setDialog, create, keepCurrent } = useProjects(), project = useApp((s) => s.projectId), name = useApp((s) => s.fs.name), ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (dialog && !d?.open) d?.showModal(); if (!dialog && d?.open) d.close(); }, [dialog]);
  return (
    <dialog ref={ref} className="chem projects" onClose={() => setDialog(false)} aria-label="Mes projets">
      {dialog && <>
        <header><h2 className="grow">Mes projets</h2><button type="button" className="icon" aria-label="Fermer" onClick={() => setDialog(false)}><X size={18} /></button></header>
        <div className="proj-body">
          <div className="two"><button type="button" className="btn go" onClick={create}><Plus size={16} />Nouveau procédé</button>{!project && <button type="button" className="btn" onClick={keepCurrent}>Enregistrer « {name} »</button>}</div>
          {full && <p className="note critique">La mémoire du navigateur est pleine ou bloquée. Exportez vos projets en fichiers pour ne pas les perdre.</p>}
          {list.length ? <ul className="proj-list">{list.map((e) => <Row key={e.id} e={e} current={e.id === project} />)}</ul> : <p className="muted">Aucun projet pour l'instant. Un nouveau procédé s'enregistre ici dès sa première modification.</p>}
        </div>
        <footer>{place === 'compte' ? 'Enregistrés sur votre compte Claude : vous les retrouvez sur vos autres appareils.' : place === 'echec' ? 'Votre compte Claude n\'a pas répondu. Les projets restent dans ce navigateur et seront envoyés plus tard.' : 'Enregistrés dans ce navigateur, sur cet appareil. Exportez un projet pour le garder ailleurs.'}</footer>
      </>}
    </dialog>
  );
}
