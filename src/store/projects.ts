/** Projets enregistrés : dans le navigateur, et sur le compte Claude quand la page y est hébergée. Le procédé ouvert s'enregistre tout seul. */
import { create } from 'zustand';
import { z } from 'zod';
import { blank } from '../atelier/templates';
import { FlowsheetSchema, type Flowsheet } from '../engine/schema';
import { accountStore } from './cloud';
import { useApp } from './index';

const EntrySchema = z.object({ id: z.string().min(1), name: z.string(), updated: z.number(), units: z.number(), /** Date de la dernière version reçue par le compte */ synced: z.number().default(0) });
export type Entry = z.infer<typeof EntrySchema>;
const IndexSchema = z.object({ list: z.array(EntrySchema), /** Suppressions à transmettre au compte */ gone: z.array(z.string()) });
const INDEX = 'simulateur-procedes:projets', body = (id: string) => `simulateur-procedes:projet:${id}`;
/** Enregistrement : `locale` tant que le compte n'a pas répondu, `compte` ensuite, `echec` si une écriture a été refusée */
export type Place = 'locale' | 'compte' | 'echec';

interface ProjectState {
  list: Entry[]; place: Place; full: boolean; dialog: boolean;
  setDialog: (o: boolean) => void;
  create: () => void;
  /** Enregistre le procédé affiché comme nouveau projet */
  keepCurrent: () => void;
  open: (id: string) => void;
  duplicate: (id: string) => void;
  remove: (id: string) => void;
  read: (id: string) => Flowsheet | null;
  /** Compare avec le compte : la version la plus récente l'emporte */
  sync: () => Promise<void>;
}

const get = (k: string): unknown => { try { return JSON.parse(localStorage.getItem(k) ?? 'null'); } catch { return null; } };
const put = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
const drop = (k: string) => { try { localStorage.removeItem(k); } catch { /* stockage indisponible */ } };
const saved = IndexSchema.safeParse(get(INDEX)), start = saved.success ? saved.data : { list: [], gone: [] };
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const sort = (l: Entry[]) => [...l].sort((a, b) => b.updated - a.updated);
let gone = start.gone;
/** Copie en mémoire : les projets restent utilisables pendant la visite même sans stockage */
const mem = new Map<string, Flowsheet>();

export const useProjects = create<ProjectState>()((set, state) => {
  const index = (list: Entry[]) => { set({ list: sort(list) }); return put(INDEX, { list, gone }); };
  const write = (id: string, fs: Flowsheet, updated = Date.now(), synced?: number) => {
    const old = state().list.find((e) => e.id === id), e: Entry = { id, name: fs.name, updated, units: fs.nodes.length, synced: synced ?? old?.synced ?? 0 };
    mem.set(id, fs); gone = gone.filter((g) => g !== id);
    const ok = put(body(id), fs); set({ full: !(index([...state().list.filter((x) => x.id !== id), e]) && ok) });
  };
  const unique = (name: string) => { const names = state().list.map((e) => e.name); if (!names.includes(name)) return name; let i = 2; while (names.includes(`${name} ${i}`)) i++; return `${name} ${i}`; };

  /** Une seule écriture à la fois vers le compte ; les modifications faites entre-temps partent au tour suivant */
  let sending = false, again = false;
  const push = async () => {
    if (sending) { again = true; return; }
    sending = true;
    try {
      const store = await accountStore();
      if (store) {
        for (const id of [...gone]) { await store.doc(`p-${id}`).delete(); gone = gone.filter((g) => g !== id); index(state().list); }
        for (const e of state().list.filter((x) => x.updated > x.synced)) {
          const fs = state().read(e.id);
          if (!fs) continue;
          await store.doc(`p-${e.id}`).set({ name: e.name, updated: e.updated, units: e.units, json: JSON.stringify(fs) });
          index(state().list.map((x) => (x.id === e.id ? { ...x, synced: e.updated } : x)));
        }
        set({ place: 'compte' });
      }
    } catch { set({ place: 'echec' }); }
    sending = false;
    if (again) { again = false; void push(); }
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const later = () => { clearTimeout(timer); timer = setTimeout(() => void push(), 1500); };

  // Le procédé ouvert suit son projet. Un chargement n'est pas une modification.
  useApp.subscribe((s, p) => { if (s.fs !== p.fs && s.projectId && s.projectId === p.projectId && s.loadId === p.loadId) { write(s.projectId, s.fs); later(); } });
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && state().list.some((e) => e.updated > e.synced)) void push(); });

  return {
    list: sort(start.list), place: 'locale', full: false, dialog: false,
    setDialog: (dialog) => { set({ dialog }); if (dialog) void state().sync(); },
    create: () => { const app = useApp.getState(); app.load(blank(unique('Nouveau procédé')), null, newId()); if (app.view === 'usine') app.setView('scinde'); set({ dialog: false }); },
    keepCurrent: () => {
      const { fs, presetId } = useApp.getState(), id = newId(), copy = { ...fs, name: unique(presetId ? `${fs.name} (copie)` : fs.name) };
      write(id, copy); useApp.getState().adopt(copy, id); later();
    },
    open: (id) => { const fs = state().read(id); if (fs) { useApp.getState().load(fs, null, id); set({ dialog: false }); } else useApp.getState().setNotice({ text: 'Ce projet est illisible. Il n\'a pas été ouvert.', error: true }); },
    duplicate: (id) => { const fs = state().read(id); if (fs) { write(newId(), { ...structuredClone(fs), name: unique(`${fs.name} (copie)`) }); later(); } },
    remove: (id) => {
      gone = [...gone, id]; mem.delete(id); drop(body(id)); index(state().list.filter((e) => e.id !== id)); useApp.getState().forget(id); later();
    },
    read: (id) => { const m = mem.get(id); if (m) return m; const p = FlowsheetSchema.safeParse(get(body(id))); return p.success ? p.data : null; },
    sync: async () => {
      const store = await accountStore();
      if (!store) return;
      try {
        const q = await store.get(), seen = new Set<string>();
        for (const d of q.docs) {
          const v = d.data(), id = d.id.replace(/^p-/, '');
          if (!d.id.startsWith('p-') || gone.includes(id) || typeof v?.json !== 'string' || typeof v.updated !== 'number') continue;
          seen.add(id);
          const mine = state().list.find((e) => e.id === id);
          if (mine && mine.updated >= v.updated) { if (mine.updated === v.updated && mine.synced !== mine.updated) index(state().list.map((e) => (e.id === id ? { ...e, synced: e.updated } : e))); continue; }
          let raw: unknown = null; try { raw = JSON.parse(v.json); } catch { continue; }
          const p = FlowsheetSchema.safeParse(raw);
          if (!p.success) continue;
          write(id, p.data, v.updated, v.updated);
          if (useApp.getState().projectId === id) useApp.getState().load(p.data, null, id);
        }
        // Supprimé depuis un autre appareil : seulement si le compte a répondu en entier, et si rien n'attend ici
        if (!q.metadata.fromCache) for (const e of state().list) if (e.synced && e.synced === e.updated && !seen.has(e.id)) { mem.delete(e.id); drop(body(e.id)); index(state().list.filter((x) => x.id !== e.id)); useApp.getState().forget(e.id); }
        set({ place: 'compte' });
      } catch { set({ place: 'echec' }); return; }
      await push();
    },
  };
});
