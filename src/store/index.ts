import { create } from 'zustand';
import { FlowsheetSchema, type ComponentSpec, type Flowsheet, type ParamValue, type ProcessEdge, type ReactionSpec, type SimulationResult, type UnitType } from '../engine/schema';
import { PRESETS } from '../engine/presets';
import { unitModel } from '../engine/units';
import { rangeOf, type ThermalRange } from '../ui/thermal';
import { engine } from './engine';

export type ViewMode = 'scinde' | 'pfd' | 'usine';
export type Selection = { kind: 'node' | 'edge'; id: string } | null;
const KEY = 'simulateur-procedes:v1';

export interface AppState {
  fs: Flowsheet;
  /** Change à chaque chargement complet : force le recadrage des vues */
  loadId: number;
  presetId: string | null;
  result: SimulationResult | null;
  range: ThermalRange;
  busy: boolean;
  engineError: string | null;
  selected: Selection;
  view: ViewMode;
  editor: boolean;
  past: Flowsheet[];
  notice: { text: string; error?: boolean } | null;

  load: (fs: Flowsheet, presetId?: string | null) => void;
  importJson: (text: string) => void;
  edit: (f: (d: Flowsheet) => void) => void;
  undo: () => void;
  select: (s: Selection) => void;
  setView: (v: ViewMode) => void;
  setEditor: (o: boolean) => void;
  setNotice: (n: AppState['notice']) => void;
  setParam: (id: string, key: string, v: ParamValue) => void;
  addNode: (t: UnitType, x: number, y: number) => void;
  removeNodes: (ids: string[]) => void;
  removeEdges: (ids: string[]) => void;
  moveNodes: (moves: { id: string; x: number; y: number }[]) => void;
  connect: (e: Omit<ProcessEdge, 'id'>) => void;
  setChemistry: (c: ComponentSpec[], r: ReactionSpec[]) => void;
}

function initial(): { fs: Flowsheet; presetId: string | null } {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) { const p = FlowsheetSchema.safeParse(JSON.parse(raw)); if (p.success) return { fs: p.data, presetId: PRESETS.find((q) => q.title === p.data.name)?.id ?? null }; }
  } catch { /* stockage indisponible ou contenu illisible : on repart du premier scénario */ }
  return { fs: structuredClone(PRESETS[0].flowsheet), presetId: PRESETS[0].id };
}
function persist(fs: Flowsheet) { try { localStorage.setItem(KEY, JSON.stringify(fs)); } catch { /* quota ou navigation privée */ } }
const freshId = (used: string[], prefix: string) => { let i = 1; while (used.includes(`${prefix}${i}`)) i++; return `${prefix}${i}`; };

let timer: ReturnType<typeof setTimeout> | undefined, running = false, again = false;

export const useApp = create<AppState>()((set, get) => {
  /** Un seul calcul à la fois ; les modifications intermédiaires sont fusionnées. */
  const run = async () => {
    if (running) { again = true; return; }
    running = true;
    set({ busy: true });
    try {
      const result = await engine.solveSteady(get().fs);
      if (!again) set({ result, range: rangeOf(result), engineError: null });
    } catch (e) { set({ engineError: e instanceof Error ? e.message : String(e) }); }
    running = false;
    if (again) { again = false; void run(); } else set({ busy: false });
  };
  const schedule = (ms = 120) => { clearTimeout(timer); timer = setTimeout(() => void run(), ms); };
  const commit = (fs: Flowsheet, solve = true) => { persist(fs); if (solve) schedule(); };
  const first = initial();
  schedule(0);

  return {
    fs: first.fs, presetId: first.presetId, loadId: 0, result: null, range: rangeOf(null), busy: true, engineError: null,
    selected: null, view: 'scinde', editor: false, past: [], notice: null,

    load: (fs, presetId = null) => {
      set((s) => ({ fs: structuredClone(fs), presetId, loadId: s.loadId + 1, selected: null, past: [...s.past.slice(-30), s.fs], result: null }));
      commit(get().fs);
    },
    importJson: (text) => {
      try {
        const p = FlowsheetSchema.safeParse(JSON.parse(text));
        if (!p.success) { const i = p.error.issues[0]; set({ notice: { text: `Fichier refusé : ${i.path.join('.') || 'racine'}, ${i.message}`, error: true } }); return; }
        get().load(p.data);
        set({ notice: { text: `« ${p.data.name} » importé.` } });
      } catch { set({ notice: { text: 'Fichier refusé : ce n\'est pas du JSON valide.', error: true } }); }
    },
    edit: (f) => {
      const old = get().fs, next = structuredClone(old);
      f(next);
      set((s) => ({ fs: next, past: [...s.past.slice(-30), old] }));
      commit(next);
    },
    undo: () => {
      const past = get().past, prev = past[past.length - 1];
      if (!prev) return;
      set((s) => ({ fs: prev, past: past.slice(0, -1), selected: s.selected && [...prev.nodes, ...prev.edges].some((n) => n.id === s.selected?.id) ? s.selected : null }));
      commit(prev);
    },
    select: (selected) => { const c = get().selected; if (c?.id !== selected?.id || c?.kind !== selected?.kind) set({ selected }); },
    setView: (view) => set({ view }),
    setEditor: (editor) => set({ editor }),
    setNotice: (notice) => set({ notice }),
    setParam: (id, key, v) => get().edit((d) => { const n = d.nodes.find((x) => x.id === id); if (n) n.params[key] = v; }),
    addNode: (t, x, y) => {
      const fs = get().fs, m = unitModel(t), id = freshId(fs.nodes.map((n) => n.id), t.slice(0, 2));
      get().edit((d) => {
        const params: Record<string, ParamValue> = {};
        // Une nouvelle alimentation utilise un composé déjà présent dans le procédé
        if (t === 'feed') params.flows = { [d.compounds[0]?.id ?? 'eau']: 10 };
        d.nodes.push({ id, type: t, name: `${m.label} ${fs.nodes.filter((n) => n.type === t).length + 1}`, position: { x, y }, params });
      });
      set({ selected: { kind: 'node', id } });
    },
    removeNodes: (ids) => { if (!ids.length) return; get().edit((d) => { d.nodes = d.nodes.filter((n) => !ids.includes(n.id)); d.edges = d.edges.filter((e) => !ids.includes(e.source) && !ids.includes(e.target)); }); set({ selected: null }); },
    removeEdges: (ids) => { if (!ids.some((i) => get().fs.edges.some((e) => e.id === i))) return; get().edit((d) => { d.edges = d.edges.filter((e) => !ids.includes(e.id)); }); set({ selected: null }); },
    moveNodes: (moves) => {
      const next = structuredClone(get().fs);
      for (const m of moves) { const n = next.nodes.find((x) => x.id === m.id); if (n) n.position = { x: m.x, y: m.y }; }
      set({ fs: next }); commit(next, false);
    },
    connect: (e) => get().edit((d) => {
      // Un port n'accepte qu'une liaison : la nouvelle remplace l'ancienne
      d.edges = d.edges.filter((x) => !(x.target === e.target && x.targetPort === e.targetPort) && !(x.source === e.source && x.sourcePort === e.sourcePort));
      d.edges.push({ ...e, id: freshId(d.edges.map((x) => x.id), 'c') });
    }),
    setChemistry: (compounds, reactions) => get().edit((d) => { d.compounds = compounds; d.reactions = reactions; }),
  };
});
export const compName = (fs: Flowsheet, id: string) => fs.compounds.find((c) => c.id === id)?.name ?? id;
