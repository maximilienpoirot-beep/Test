/** Déroulement d'une demande : parseur local d'abord, modèle de langage ensuite s'il est disponible. */
import { PRESETS } from '../engine/presets';
import { useApp } from '../store';
import { useScene } from '../store/scene';
import { LlmError, LlmSession, llmStatus, summary } from './llmClient';
import { parseCommand, suggestions, type Call } from './localParser';
import { nextId, pending, useJarvis, type CallCard } from './store';
import { runTool, type Outcome } from './tools';

const ui = () => useJarvis.getState();
/** Phrase prononcée à la fin d'une demande ; la voix s'y branche */
type Listener = (text: string) => void;
const listeners = new Set<Listener>();
export const onReply = (f: Listener) => { listeners.add(f); return () => { listeners.delete(f); }; };
const speak = (text: string) => listeners.forEach((f) => f(text));
export const say = speak;

/** Exécute un outil en montrant l'appel dans la conversation */
export async function callTool(entry: number, name: string, input: unknown, confirmed = false, id = nextId()): Promise<Outcome> {
  const base: CallCard = { id, name, input, state: 'en cours' };
  ui().setCall(entry, base);
  const outcome = await runTool(name, input, confirmed);
  ui().setCall(entry, { ...base, outcome, state: outcome.status });
  return outcome;
}
const llm = new LlmSession();
export const llmNote = (t: string) => llm.note(t);
let stop: AbortController | null = null;
/** Interrompt la réponse du modèle en cours ; un calcul déjà lancé se termine */
export const interrupt = () => stop?.abort();
/** Interroge le proxy : à l'ouverture de la console, pour ne rien demander à qui n'utilise pas le copilote */
export async function checkOnline() { useJarvis.setState({ online: await llmStatus() }); }

async function runLlm(text: string) {
  const entry = ui().add({ who: 'jarvis', text: '', via: 'ia' }), { fs, result, selected, dyn } = useApp.getState();
  stop = new AbortController();
  try {
    const state = summary(fs, result, selected?.id ?? null, { mode: dyn ? 'dynamique' : 'permanent', holo: useScene.getState().holo, presets: PRESETS.map((p) => ({ id: p.id, title: p.title })) });
    const r = await llm.send(text, state, (name, input) => callTool(entry, name, input), stop.signal);
    ui().patch(entry, () => r);
    // Un chiffre sans source n'est jamais prononcé
    speak(r.warning ? 'Ma réponse contient un chiffre que je n\'ai pas pu vérifier. Lisez l\'avertissement à l\'écran.' : r.text);
  } catch (e) {
    const t = e instanceof LlmError ? e.message : 'Le copilote a rencontré une erreur.';
    ui().patch(entry, () => ({ text: t, suggestions: suggestions(fs) })); speak(t);
    if (!(e instanceof LlmError)) throw e;
    void checkOnline();
  } finally { stop = null; }
}
async function runLocal(calls: Call[]) {
  const entry = ui().add({ who: 'jarvis', text: '', via: 'local' }), said: string[] = [];
  for (const c of calls) { const o = await callTool(entry, c.name, c.input); llm.note(`${c.name} : ${o.say}`); said.push(o.status === 'confirmation' ? `${o.say} ${o.reason.replace(/\.$/, '')}. Confirmez-vous ?` : o.say); if (o.status !== 'ok') break; }
  const text = said.join(' ');
  ui().patch(entry, () => ({ text })); speak(text);
}
/** La demande n'a pas été comprise localement et aucun modèle n'a répondu */
function fallback(reason?: string) {
  const text = reason ?? 'Je n\'ai pas compris cette demande.';
  ui().add({ who: 'jarvis', text, via: 'local', suggestions: suggestions(useApp.getState().fs) }); speak(text);
}

export async function answer(accept: boolean, callId?: number) {
  const p = pending(callId);
  if (!p) return false;
  if (accept) {
    const o = await callTool(p.entry.id, p.call.name, p.call.input, true, p.call.id);
    llm.note(`Confirmé par l'utilisateur, ${p.call.name} : ${o.say}`);
    ui().patch(p.entry.id, () => ({ text: o.say })); speak(o.say);
  } else {
    ui().setCall(p.entry.id, { ...p.call, state: 'refusé' }); llm.note(`Refusé par l'utilisateur : ${p.call.name}`);
    ui().patch(p.entry.id, () => ({ text: 'Abandonné, rien n\'a été modifié.' })); speak('Abandonné.');
  }
  return true;
}

let queue: Promise<void> = Promise.resolve();
/** Une demande à la fois, dans l'ordre d'arrivée */
export function submit(text: string): Promise<void> {
  const t = text.trim();
  if (!t) return Promise.resolve();
  queue = queue.then(async () => {
    useJarvis.setState({ busy: true });
    ui().add({ who: 'vous', text: t });
    try {
      const { fs, selected } = useApp.getState(), p = parseCommand(t, { fs, selected: selected?.kind === 'node' ? selected.id : null }), waiting = pending();
      if (p.kind === 'reply') { if (!(await answer(p.answer === 'oui'))) fallback('Aucune action n\'attend de confirmation.'); }
      else if (waiting && p.kind === 'calls' && p.calls[0].name === 'undo_last_jarvis_action') await answer(false);
      else {
        // Une nouvelle demande rend caduque la proposition précédente
        if (waiting) { ui().setCall(waiting.entry.id, { ...waiting.call, state: 'refusé' }); ui().patch(waiting.entry.id, () => ({ text: 'Proposition abandonnée au profit de la demande suivante : rien n\'a été modifié.' })); llm.note(`Abandonné sans confirmation : ${waiting.call.name}`); }
        if (p.kind === 'calls') await runLocal(p.calls); else if (ui().online) await runLlm(t); else fallback(p.reason);
      }
    } catch (e) { fallback(`Erreur : ${e instanceof Error ? e.message : String(e)}`); }
    useJarvis.setState({ busy: false });
  });
  return queue;
}
