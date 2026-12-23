/** Console du copilote : bouton-orbe, conversation, saisie. */
import { useEffect, useRef, useState } from 'react';
import { SendHorizontal, X } from 'lucide-react';
import { checkOnline, submit } from '../../jarvis/session';
import { suggestions } from '../../jarvis/localParser';
import { useJarvis } from '../../jarvis/store';
import { useApp } from '../../store';
import { useScene } from '../../store/scene';
import { ToolCard } from './ToolCard';

function Thread() {
  const entries = useJarvis((s) => s.entries), busy = useJarvis((s) => s.busy), fs = useApp((s) => s.fs), end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [entries, busy]);
  const chips = (list: string[]) => <div className="jchips">{list.map((t) => <button key={t} type="button" onClick={() => void submit(t)}>{t}</button>)}</div>;
  return (
    <div className="jthread" aria-live="polite">
      {!entries.length && <><p>Demandez une valeur ou donnez un ordre. Chaque chiffre vient d'un calcul du moteur, visible sous la réponse.</p>{chips(suggestions(fs))}</>}
      {entries.map((e) => <div key={e.id} className={`jmsg ${e.who}`}>{e.text && <p>{e.text}</p>}{e.warning && <p className="jwarn">{e.warning}</p>}{e.calls.map((c) => <ToolCard key={c.id} c={c} />)}{e.suggestions && chips(e.suggestions)}</div>)}
      {busy && <p className="jbusy">Calcul en cours…</p>}
      <div ref={end} />
    </div>
  );
}
export function JarvisConsole() {
  const open = useJarvis((s) => s.open), setOpen = useJarvis((s) => s.setOpen), busy = useJarvis((s) => s.busy), online = useJarvis((s) => s.online), holo = useScene((s) => s.holo), [text, setText] = useState(''), field = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open) { field.current?.focus(); void checkOnline(); } }, [open]);
  const send = () => { const t = text; setText(''); void submit(t); };
  return (
    <div className={`copilot ${holo ? 'dark' : ''}`}>
      {open && (
        <section className="jpanel" aria-label="Copilote J.A.R.V.I.S.">
          <header><b>J.A.R.V.I.S.</b>{online !== null && <span className="jmode" title={online ? 'Les demandes libres passent par le proxy local, puis par l\'API Anthropic' : 'Les commandes courantes sont traitées sur cette machine. Pour les demandes libres : voir .env.example'}>{online ? 'IA connectée' : 'Mode local (sans clé API)'}</span>}<span className="grow" /><button type="button" className="icon" aria-label="Fermer le copilote" onClick={() => setOpen(false)}><X size={16} /></button></header>
          <Thread />
          <form onSubmit={(e) => { e.preventDefault(); send(); }}>
            <input ref={field} value={text} onChange={(e) => setText(e.target.value)} placeholder="Passe la purge à 10 %" aria-label="Commande" autoComplete="off" onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }} />
            <button type="submit" aria-label="Envoyer" disabled={!text.trim()}><SendHorizontal size={16} /></button>
          </form>
        </section>
      )}
      <button type="button" className={`orb ${busy ? 'busy' : ''}`} aria-expanded={open} aria-label="Copilote J.A.R.V.I.S." title="Copilote J.A.R.V.I.S." onClick={() => setOpen(!open)}><i /></button>
    </div>
  );
}
