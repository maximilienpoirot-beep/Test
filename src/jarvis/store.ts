/** État du copilote : fil de la conversation, appels d'outils visibles, demande en attente de validation. */
import { create } from 'zustand';
import type { Outcome } from './tools';

export interface CallCard { id: number; name: string; input: unknown; state: 'en cours' | 'ok' | 'erreur' | 'confirmation' | 'refusé'; outcome?: Outcome }
export interface Entry { id: number; who: 'vous' | 'jarvis'; text: string; via?: 'local' | 'ia'; calls: CallCard[]; suggestions?: string[]; /** Avertissement affiché sous la réponse */ warning?: string }
interface JarvisState {
  open: boolean;
  busy: boolean;
  entries: Entry[];
  setOpen: (open: boolean) => void;
  add: (e: Omit<Entry, 'id' | 'calls'> & { calls?: CallCard[] }) => number;
  patch: (id: number, f: (e: Entry) => Partial<Entry>) => void;
  setCall: (entry: number, call: CallCard) => void;
  clear: () => void;
}
let seq = 0;
export const nextId = () => ++seq;
export const useJarvis = create<JarvisState>()((set) => ({
  open: false, busy: false, entries: [],
  setOpen: (open) => set({ open }),
  add: (e) => { const id = nextId(); set((s) => ({ entries: [...s.entries.slice(-60), { calls: [], ...e, id }] })); return id; },
  patch: (id, f) => set((s) => ({ entries: s.entries.map((e) => (e.id === id ? { ...e, ...f(e) } : e)) })),
  setCall: (entry, call) => set((s) => ({ entries: s.entries.map((e) => (e.id !== entry ? e : { ...e, calls: e.calls.some((c) => c.id === call.id) ? e.calls.map((c) => (c.id === call.id ? call : c)) : [...e.calls, call] })) })),
  clear: () => set({ entries: [] }),
}));
/** Dernière action qui attend un oui ou un non */
export function pending(): { entry: Entry; call: CallCard } | null {
  for (const entry of [...useJarvis.getState().entries].reverse()) for (const call of [...entry.calls].reverse()) if (call.state === 'confirmation') return { entry, call };
  return null;
}
