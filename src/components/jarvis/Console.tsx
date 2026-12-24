/** Console du copilote : bouton-orbe, conversation, saisie. */
import { useEffect, useRef, useState } from 'react';
import { Hand, Mic, SendHorizontal, Settings2, Volume2, VolumeX, X } from 'lucide-react';
import { checkOnline, submit } from '../../jarvis/session';
import { suggestions } from '../../jarvis/localParser';
import { useJarvis } from '../../jarvis/store';
import { canListen, startListening, startVoice, stopListening } from '../../jarvis/voice';
import { startWatch } from '../../jarvis/watch';
import { useApp } from '../../store';
import { useScene } from '../../store/scene';
import { AlertToast } from './AlertToast';
import { HandPanel } from './HandPanel';
import { Orb } from './Orb';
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
function Settings({ hands, setHands }: { hands: boolean; setHands: (on: boolean) => void }) {
  const alertsOn = useJarvis((s) => s.alertsOn), voiceAlerts = useJarvis((s) => s.voiceAlerts), hud = useScene((s) => s.hud), { setPrefs } = useJarvis.getState();
  const row = (label: string, on: boolean, set: (v: boolean) => void, disabled = false) => <label><input type="checkbox" checked={on} disabled={disabled} onChange={(e) => set(e.target.checked)} />{label}</label>;
  return (
    <div className="jset">
      {row('Alertes proactives', alertsOn, (v) => setPrefs({ alertsOn: v }))}
      {row('Voix proactive (lire les alertes)', voiceAlerts, (v) => setPrefs({ voiceAlerts: v }), !alertsOn)}
      {row('HUD en mode hologramme', hud, (v) => useScene.getState().setHud(v))}
      <p>Le micro n'est actif que pendant l'appui. Selon le navigateur, la reconnaissance vocale peut envoyer le son à son éditeur.</p>
      <button type="button" className="jhand" aria-pressed={hands} onClick={() => setHands(!hands)}><Hand size={15} />{hands ? 'Désactiver gestes' : 'Activer gestes'}</button>
      <p>Les gestes utilisent la webcam. L'image est analysée dans le navigateur et n'en sort pas ; la première activation télécharge le modèle de détection.</p>
    </div>
  );
}
export function JarvisConsole() {
  const open = useJarvis((s) => s.open), setOpen = useJarvis((s) => s.setOpen), online = useJarvis((s) => s.online), holo = useScene((s) => s.holo), listening = useJarvis((s) => s.listening), heard = useJarvis((s) => s.heard), muted = useJarvis((s) => s.muted), voiceError = useJarvis((s) => s.voiceError), [text, setText] = useState(''), [set, setSet] = useState(false), [hands, setHands] = useState(false), field = useRef<HTMLInputElement>(null);
  useEffect(() => { const a = startWatch(), b = startVoice(); return () => { a(); b(); }; }, []);
  useEffect(() => { if (open) { field.current?.focus(); void checkOnline(); } }, [open]);
  const send = () => { if (listening) return; const t = text; setText(''); void submit(t); };
  return (
    <div className={`copilot ${holo ? 'dark' : ''}`}>
      {hands && <HandPanel onClose={() => setHands(false)} />}
      <AlertToast />
      {open && (
        <section className="jpanel" aria-label="Copilote J.A.R.V.I.S.">
          <header><b>J.A.R.V.I.S.</b>{online !== null && <span className="jmode" title={online ? 'Les demandes libres passent par le proxy local, puis par l\'API Anthropic' : 'Les commandes courantes sont traitées sur cette machine. Pour les demandes libres : voir .env.example'}>{online ? 'IA connectée' : 'Mode local (sans clé API)'}</span>}<span className="grow" />
            <button type="button" className="icon" aria-pressed={muted} aria-label={muted ? 'Activer la voix' : 'Couper la voix'} title={muted ? 'Activer la voix' : 'Couper la voix'} onClick={() => useJarvis.getState().setPrefs({ muted: !muted })}>{muted ? <VolumeX size={16} /> : <Volume2 size={16} />}</button>
            <button type="button" className="icon" aria-expanded={set} aria-label="Réglages du copilote" title="Réglages" onClick={() => setSet(!set)}><Settings2 size={16} /></button>
            <button type="button" className="icon" aria-label="Fermer le copilote" onClick={() => setOpen(false)}><X size={16} /></button></header>
          {set && <Settings hands={hands} setHands={setHands} />}
          <Thread />
          {voiceError && <p className="jwarn jpad">{voiceError}</p>}
          <form onSubmit={(e) => { e.preventDefault(); send(); }}>
            <input ref={field} value={listening ? heard : text} readOnly={listening} onChange={(e) => setText(e.target.value)} placeholder={listening ? 'Je vous écoute…' : 'Passe la purge à 10 %'} aria-label="Commande" autoComplete="off" onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }} />
            {canListen() && <button type="button" className={listening ? 'on' : ''} aria-pressed={listening} aria-label={listening ? 'Terminer et envoyer' : 'Parler'} title="Parler (ou maintenez V)" onClick={() => (listening ? stopListening() : startListening())}><Mic size={16} /></button>}
            <button type="submit" aria-label="Envoyer" disabled={!text.trim()}><SendHorizontal size={16} /></button>
          </form>
        </section>
      )}
      {listening && !open && <p className="jheard">{heard || 'Je vous écoute…'}</p>}
      <Orb />
    </div>
  );
}
