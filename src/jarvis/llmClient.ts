/**
 * Boucle d'appel d'outils côté navigateur. Le modèle demande, les exécuteurs de tools.ts calculent, le proxy garde la clé.
 * L'historique ne fait que s'allonger : les blocs de l'assistant sont renvoyés tels quels, un tour raté n'y entre jamais.
 */
import { z } from 'zod';
import type { Flowsheet, SimulationResult } from '../engine/schema';
import { unverified } from './numbers';
import type { Outcome } from './tools';

export const MAX_STEPS = 5;
const MAX_MESSAGES = 120;
type Block = { type: string; [k: string]: unknown };
type UserBlock = { type: 'text'; text: string } | { type: 'tool_result'; tool_use_id: string; content: string; is_error?: boolean };
type Message = { role: 'user'; content: UserBlock[] } | { role: 'assistant'; content: Block[] };
const ReplySchema = z.object({ stop_reason: z.string().nullable(), content: z.array(z.looseObject({ type: z.string() })) });
const ToolUse = z.object({ type: z.literal('tool_use'), id: z.string(), name: z.string(), input: z.unknown() });

export class LlmError extends Error {}
export interface LlmReply { text: string; warning?: string }
export type Exec = (name: string, input: unknown) => Promise<Outcome>;
type Fetch = typeof fetch;

/** Vrai si le proxy répond avec une clé et un modèle. Hébergement statique, hors ligne : faux, sans erreur. */
export async function llmStatus(get: Fetch = fetch): Promise<boolean> {
  try {
    const r = await get('/api/jarvis/status', { signal: AbortSignal.timeout(4000) });
    return r.ok && z.object({ active: z.boolean() }).parse(await r.json()).active;
  } catch { return false; }
}
/** Résumé compact : identifiants, noms, types, alertes. Aucune valeur calculée, le modèle doit appeler un outil. */
export function summary(fs: Flowsheet, r: SimulationResult | null, selected: string | null, extra: { mode: string; holo: boolean; presets: { id: string; title: string }[] }): string {
  return JSON.stringify({
    procede: fs.name, equipements: fs.nodes.map((n) => ({ id: n.id, nom: n.name, type: n.type })), liaisons: fs.edges.map((e) => ({ id: e.id, de: e.source, vers: e.target })), selection: selected, mode: extra.mode, hologramme: extra.holo,
    converge: r?.converged ?? null, alertes: (r?.alerts ?? []).filter((a) => a.level !== 'info').map((a) => ({ niveau: a.level, code: a.code, equipement: a.nodeId })), scenarios: extra.presets,
  });
}
const forModel = (o: Outcome) => JSON.stringify(o.status === 'ok' ? o.data : o.status === 'confirmation' ? { requiresConfirmation: true, demande: o.say, raison: o.reason, etat: 'non exécuté, en attente du clic de l\'utilisateur' } : { erreur: o.say });

export class LlmSession {
  private history: Message[] = [];
  private journal: string[] = [];
  private post: Fetch;
  constructor(post: Fetch = (...a) => fetch(...a)) { this.post = post; }
  /** Action faite hors du modèle (commande locale, confirmation) : signalée au message suivant */
  note(t: string) { this.journal.push(t); if (this.journal.length > 20) this.journal.shift(); }
  reset() { this.history = []; this.journal = []; }
  get length() { return this.history.length; }

  private async turn(messages: Message[], signal?: AbortSignal) {
    let r: Response;
    try { r = await this.post('/api/jarvis', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages }), signal }); }
    catch (e) { if (signal?.aborted) throw new LlmError('Demande interrompue.'); throw new LlmError(`Proxy injoignable${e instanceof Error && e.name === 'TimeoutError' ? ' (délai dépassé)' : ''}.`); }
    const body: unknown = await r.json().catch(() => null);
    if (!r.ok) throw new LlmError(z.object({ error: z.string() }).safeParse(body).data?.error ?? `Le proxy a répondu ${r.status}.`);
    const p = ReplySchema.safeParse(body);
    if (!p.success) throw new LlmError('Réponse illisible du proxy.');
    return p.data;
  }

  async send(text: string, state: string, exec: Exec, signal?: AbortSignal): Promise<LlmReply> {
    if (this.history.length > MAX_MESSAGES) this.reset();
    const done = this.journal.length ? `<actions_depuis>\n${this.journal.join('\n')}\n</actions_depuis>\n` : '';
    // Copie de travail : l'historique n'est remplacé qu'à la fin d'un tour complet
    const work: Message[] = [...this.history, { role: 'user', content: [{ type: 'text', text: `<etat_du_procede>\n${state}\n</etat_du_procede>\n${done}${text}` }] }], ran: string[] = [];
    try {
      const reply = await this.loop(work, ran, exec, signal);
      this.history = work; this.journal = [];
      return reply;
    } catch (e) { this.journal.push(...ran); throw e; }
  }

  private async loop(work: Message[], ran: string[], exec: Exec, signal?: AbortSignal): Promise<LlmReply> {
    let corrected = false;
    for (let step = 1; step <= MAX_STEPS; step++) {
      const r = await this.turn(work, signal);
      if (r.stop_reason === 'refusal') throw new LlmError('Le modèle a refusé de traiter cette demande.');
      // Une réponse coupée peut contenir un appel d'outil tronqué : rien n'en est exécuté
      if (!(r.stop_reason === 'end_turn' || r.stop_reason === 'tool_use') || !r.content.length) throw new LlmError('Réponse incomplète du modèle, ignorée. Reformulez votre demande.');
      work.push({ role: 'assistant', content: r.content });
      if (r.stop_reason === 'tool_use') {
        const results: UserBlock[] = [];
        for (const u of r.content.flatMap((b) => ToolUse.safeParse(b).data ?? [])) {
          if (signal?.aborted) throw new LlmError('Demande interrompue.');
          const o = await exec(u.name, u.input);
          ran.push(`${u.name} : ${o.say}`);
          results.push({ type: 'tool_result', tool_use_id: u.id, content: forModel(o), ...(o.status === 'erreur' ? { is_error: true } : {}) });
        }
        work.push({ role: 'user', content: results });
        continue;
      }
      const said = r.content.flatMap((b) => (b.type === 'text' && typeof b.text === 'string' ? [b.text] : [])).join(' ').trim();
      const bad = unverified(said, work.flatMap((m) => (m.role === 'user' ? m.content.map((b) => (b.type === 'text' ? b.text : b.content)) : [])));
      if (!bad.length) return { text: said || 'C\'est fait.' };
      if (corrected || step === MAX_STEPS) return { text: said, warning: `Non retrouvé dans les calculs du moteur : ${bad.join(' ; ')}. Ne vous y fiez pas.` };
      corrected = true;
      work.push({ role: 'user', content: [{ type: 'text', text: 'Contrôle automatique : ta réponse contient au moins un nombre qui ne figure dans aucun résultat d\'outil. Appelle l\'outil qui le fournit, ou réponds sans ce nombre.' }] });
    }
    throw new LlmError(`Arrêt après ${MAX_STEPS} étapes.${ran.length ? ' Les outils déjà exécutés restent affichés ci-dessous.' : ''}`);
  }
}
