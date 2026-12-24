/** État du copilote : fil de la conversation, appels d'outils visibles, demande en attente de validation. */
import { create } from 'zustand';
import type { Fix } from './corrections';
import type { Signal } from './proactiveMonitor';
import type { Outcome } from './tools';

export interface CallCard { id: number; name: string; input: unknown; state: 'en cours' | 'ok' | 'erreur' | 'confirmation' | 'refusé'; outcome?: Outcome }
export interface Entry { id: number; who: 'vous' | 'jarvis'; text: string; via?: 'local' | 'ia'; calls: CallCard[]; suggestions?: string[]; /** Avertissement affiché sous la réponse */ warning?: string }
/** Alerte affichée ; `searching` tant que le moteur essaie des corrections */
export interface Notice { signal: Signal; fix: Fix | null; searching: boolean }
interface Prefs { muted: boolean; alertsOn: boolean; /** Lecture vocale des alertes, désactivée par défaut */ voiceAlerts: boolean }
interface JarvisState extends Prefs {
  open: boolean;
  busy: boolean;
  /** Proxy joignable avec une clé ; null tant qu'on ne l'a pas interrogé */
  online: boolean | null;
  entries: Entry[];
  listening: boolean;
  speaking: boolean;
  /** Phrase en cours de reconnaissance */
  heard: string;
  voiceError: string | null;
  notice: Notice | null;
  setPrefs: (p: Partial<Prefs>) => void;
  setOpen: (open: boolean) => void;
  add: (e: Omit<Entry, 'id' | 'calls'> & { calls?: CallCard[] }) => number;
  patch: (id: number, f: (e: Entry) => Partial<Entry>) => void;
  setCall: (entry: number, call: CallCard) => void;
  clear: () => void;
}
const KEY = 'simulateur-procedes:jarvis', DEFAULT: Prefs = { muted: false, alertsOn: true, voiceAlerts: false };
function prefs(): Prefs { try { const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Record<keyof Prefs, unknown>>, b = (k: keyof Prefs) => (typeof v[k] === 'boolean' ? v[k] : DEFAULT[k]); return { muted: b('muted'), alertsOn: b('alertsOn'), voiceAlerts: b('voiceAlerts') }; } catch { return DEFAULT; } }
let seq = 0;
export const nextId = () => ++seq;
export const useJarvis = create<JarvisState>()((set, get) => ({
  open: false, busy: false, online: null, entries: [], listening: false, speaking: false, heard: '', voiceError: null, notice: null, ...prefs(),
  setPrefs: (p) => { set(p); const { muted, alertsOn, voiceAlerts } = get(); try { localStorage.setItem(KEY, JSON.stringify({ muted, alertsOn, voiceAlerts })); } catch { /* stockage indisponible */ } },
  setOpen: (open) => set({ open }),
  add: (e) => { const id = nextId(); set((s) => ({ entries: [...s.entries.slice(-60), { calls: [], ...e, id }] })); return id; },
  patch: (id, f) => set((s) => ({ entries: s.entries.map((e) => (e.id === id ? { ...e, ...f(e) } : e)) })),
  setCall: (entry, call) => set((s) => ({ entries: s.entries.map((e) => (e.id !== entry ? e : { ...e, calls: e.calls.some((c) => c.id === call.id) ? e.calls.map((c) => (c.id === call.id ? call : c)) : [...e.calls, call] })) })),
  clear: () => set({ entries: [] }),
}));
/** Action qui attend un oui ou un non : la dernière, ou celle demandée */
export function pending(callId?: number): { entry: Entry; call: CallCard } | null {
  for (const entry of [...useJarvis.getState().entries].reverse()) for (const call of [...entry.calls].reverse()) if (call.state === 'confirmation' && (callId === undefined || call.id === callId)) return { entry, call };
  return null;
}
