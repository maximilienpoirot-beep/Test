import { create } from 'zustand';
import type { StartMode } from '../engine/solverDynamic';
import { FlowsheetSchema, type ComponentSpec, type Flowsheet, type ParamValue, type ProcessEdge, type ReactionSpec, type RtdResult, type SimulationResult, type UnitType } from '../engine/schema';
import { PRESETS } from '../engine/presets';
import { link, newNode } from '../atelier/build';
import { rangeOf, type ThermalRange } from '../ui/thermal';
import { engine } from './engine';

export type ViewMode = 'scinde' | 'pfd' | 'usine';
import { record, SPEEDS, type History } from './history';

export interface DynState { playing: boolean; speed: number; mode: StartMode; horizon: number; units: string[]; /** Instant de la dernière injection de traceur */ tInj: number | null; hist: History }
export type Selection = { kind: 'node' | 'edge'; id: string } | null;
const KEY = 'simulateur-procedes:v1', KEY_PROJECT = 'simulateur-procedes:projet-ouvert';
/** État à retrouver avec « Annuler », y compris le projet auquel il appartient */
export interface Past { fs: Flowsheet; presetId: string | null; projectId: string | null }

export interface AppState {
  fs: Flowsheet;
  /** Change à chaque chargement complet : force le recadrage des vues */
  loadId: number;
  presetId: string | null;
  /** Projet enregistré auquel appartient le procédé affiché (voir projects.ts) */
  projectId: string | null;
  result: SimulationResult | null;
  range: ThermalRange;
  busy: boolean;
  engineError: string | null;
  selected: Selection;
  view: ViewMode;
  editor: boolean;
  editorTab: 'r' | 'c';
  past: Past[];
  dyn: DynState | null;
  rtd: RtdResult[] | null;
  /** Équipement dont la DTS vient d'être demandée : l'inspecteur ouvre l'onglet */
  rtdShow: string | null;
  notice: { text: string; error?: boolean } | null;

  load: (fs: Flowsheet, presetId?: string | null, projectId?: string | null) => void;
  /** Rattache le procédé affiché à un projet, sans le recharger */
  adopt: (fs: Flowsheet, projectId: string) => void;
  /** Détache un projet supprimé */
  forget: (projectId: string) => void;
  importJson: (text: string) => void;
  edit: (f: (d: Flowsheet) => void) => void;
  undo: () => void;
  select: (s: Selection) => void;
  setView: (v: ViewMode) => void;
  setEditor: (o: boolean, tab?: 'r' | 'c') => void;
  setNotice: (n: AppState['notice']) => void;
  setParam: (id: string, key: string, v: ParamValue) => void;
  addNode: (t: UnitType, x: number, y: number) => void;
  removeNodes: (ids: string[]) => void;
  removeEdges: (ids: string[]) => void;
  moveNodes: (moves: { id: string; x: number; y: number }[]) => void;
  connect: (e: Omit<ProcessEdge, 'id'>) => void;
  play: () => Promise<void>;
  pause: () => void;
  /** Revient à t = 0, avec le mode de démarrage choisi */
  restart: (mode?: StartMode) => Promise<void>;
  stopDyn: () => void;
  setSpeed: (v: number) => void;
  injectTracer: (nodeId?: string, moles?: number) => Promise<void>;
  /** Calcule tout de suite et attend que le résultat affiché corresponde au procédé courant */
  settle: () => Promise<void>;
  setChemistry: (c: ComponentSpec[], r: ReactionSpec[]) => void;
}

function initial(): Past {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) { const p = FlowsheetSchema.safeParse(JSON.parse(raw)); const projectId = localStorage.getItem(KEY_PROJECT); if (p.success) return { fs: p.data, projectId, presetId: projectId ? null : (PRESETS.find((q) => q.title === p.data.name)?.id ?? null) }; }
  } catch { /* stockage indisponible ou contenu illisible : on repart du premier scénario */ }
  return { fs: structuredClone(PRESETS[0].flowsheet), presetId: PRESETS[0].id, projectId: null };
}
function persist(fs: Flowsheet, projectId: string | null) { try { localStorage.setItem(KEY, JSON.stringify(fs)); if (projectId) localStorage.setItem(KEY_PROJECT, projectId); else localStorage.removeItem(KEY_PROJECT); } catch { /* quota ou navigation privée */ } }

const widen = (a: ThermalRange, b: ThermalRange): ThermalRange => ({ min: Math.min(a.min, b.min), max: Math.max(a.max, b.max) });

let timer: ReturnType<typeof setTimeout> | undefined, running = false, again = false, waiters: (() => void)[] = [];

export const useApp = create<AppState>()((set, get) => {
  /** Un seul calcul à la fois ; les modifications intermédiaires sont fusionnées. */
  const run = async () => {
    if (running) { again = true; return; }
    running = true;
    set({ busy: true });
    try {
      const fs = get().fs, dyn = get().dyn;
      if (dyn) {
        const i = await engine.dynUpdate(fs);
        if (i && get().dyn) set((s) => ({ result: i.result, range: widen(s.range, rangeOf(i.result)), engineError: null, dyn: s.dyn && { ...s.dyn, horizon: i.horizon, units: i.dynamic, ...(i.reset ? { hist: {}, tInj: null } : {}) } }));
      } else {
        const result = await engine.solveSteady(fs);
        if (!again && !get().dyn) set({ result, range: rangeOf(result), engineError: null });
      }
      if (get().rtd) set({ rtd: await engine.runRtdPulse(fs) });
    } catch (e) { set({ engineError: e instanceof Error ? e.message : String(e) }); }
    running = false;
    if (again) { again = false; void run(); } else { set({ busy: false }); const w = waiters; waiters = []; w.forEach((f) => f()); }
  };
  /** Boucle de lecture : dix images par seconde, le pas simulé suit le temps réel écoulé */
  let token = 0;
  const loop = async (me: number) => {
    let last = performance.now();
    while (me === token && get().dyn?.playing) {
      const now = performance.now(), d = get().dyn!, dt = (Math.min(250, Math.max(16, now - last)) / 1000) * d.speed;
      last = now;
      try {
        const r = await engine.stepDynamic(dt);
        if (me !== token || !get().dyn || !r) return;
        // Un lot s'arrête à la fin de sa recette
        const batch = d.units.length > 0 && d.units.every((id) => ['semi_batch', 'cip_line'].includes(get().fs.nodes.find((n) => n.id === id)?.type ?? '')), done = batch && (r.time ?? 0) >= d.horizon && (r.time ?? 0) - dt < d.horizon;
        set((s) => ({ result: r, range: widen(s.range, rangeOf(r)), dyn: s.dyn && { ...s.dyn, playing: s.dyn.playing && !done, hist: record(s.dyn.hist, r) }, ...(done ? { notice: { text: 'Cycle terminé.' } } : {}) }));
      } catch (e) { set((s) => ({ engineError: e instanceof Error ? e.message : String(e), dyn: s.dyn && { ...s.dyn, playing: false } })); return; }
      await new Promise((ok) => setTimeout(ok, Math.max(0, 100 - (performance.now() - now))));
    }
  };
  const start = async (mode: StartMode, playing: boolean) => {
    const old = get().dyn, me = ++token, i = await engine.dynStart(get().fs, mode);
    if (me !== token) return;
    const auto = SPEEDS.reduce((a, v) => (Math.abs(Math.log(v / (i.horizon / 40 || 1))) < Math.abs(Math.log(a / (i.horizon / 40 || 1))) ? v : a), 1);
    set({ result: i.result, range: rangeOf(i.result), dyn: { playing, speed: old?.speed ?? auto, mode, horizon: i.horizon, units: i.dynamic, tInj: null, hist: record({}, i.result) } });
    if (playing) void loop(me);
  };
  const halt = () => { token++; if (get().dyn) { set({ dyn: null }); void engine.dynStop(); } };
  const schedule = (ms = 120) => { clearTimeout(timer); timer = setTimeout(() => void run(), ms); };
  const commit = (fs: Flowsheet, solve = true) => { persist(fs, get().projectId); if (solve) schedule(); };
  const now = (): Past => { const { fs, presetId, projectId } = get(); return { fs, presetId, projectId }; };
  const first = initial();
  schedule(0);

  return {
    ...first, loadId: 0, result: null, range: rangeOf(null), busy: true, engineError: null,
    selected: null, view: 'scinde', editor: false, editorTab: 'r', past: [], notice: null, dyn: null, rtd: null, rtdShow: null,

    load: (fs, presetId = null, projectId = null) => {
      halt();
      const old = now();
      set((s) => ({ fs: structuredClone(fs), presetId, projectId, loadId: s.loadId + 1, selected: null, past: [...s.past.slice(-30), old], result: null, rtd: null, rtdShow: null }));
      commit(get().fs);
    },
    adopt: (fs, projectId) => {
      const { presetId, projectId: from, past } = get();
      // Les étapes précédentes du même procédé suivent le projet : « Annuler » ne le détache pas
      let k = past.length; while (k && past[k - 1].presetId === presetId && past[k - 1].projectId === from) k--;
      set({ fs, projectId, presetId: null, past: past.map((p, i) => (i < k ? p : { fs: { ...p.fs, name: fs.name }, presetId: null, projectId })) }); persist(fs, projectId);
    },
    forget: (id) => { set((s) => ({ projectId: s.projectId === id ? null : s.projectId, past: s.past.map((p) => (p.projectId === id ? { ...p, projectId: null } : p)) })); persist(get().fs, get().projectId); },
    importJson: (text) => {
      try {
        const p = FlowsheetSchema.safeParse(JSON.parse(text));
        if (!p.success) { const i = p.error.issues[0]; set({ notice: { text: `Fichier refusé : ${i.path.join('.') || 'racine'}, ${i.message}`, error: true } }); return; }
        get().load(p.data);
        set({ notice: { text: `« ${p.data.name} » importé.` } });
      } catch { set({ notice: { text: 'Fichier refusé : ce n\'est pas du JSON valide.', error: true } }); }
    },
    edit: (f) => {
      const old = now(), next = structuredClone(old.fs);
      f(next);
      set((s) => ({ fs: next, past: [...s.past.slice(-30), old] }));
      commit(next);
    },
    undo: () => {
      const past = get().past, prev = past[past.length - 1];
      if (!prev) return;
      // Revenir à un autre procédé recadre les vues, comme un chargement
      const other = prev.projectId !== get().projectId || prev.presetId !== get().presetId;
      if (other) halt();
      set((s) => ({ ...prev, past: past.slice(0, -1), loadId: s.loadId + Number(other), selected: s.selected && [...prev.fs.nodes, ...prev.fs.edges].some((n) => n.id === s.selected?.id) ? s.selected : null }));
      commit(prev.fs);
    },
    select: (selected) => { const c = get().selected; if (c?.id !== selected?.id || c?.kind !== selected?.kind) set({ selected }); },
    setView: (view) => set({ view }),
    setEditor: (editor, tab) => set((s) => ({ editor, editorTab: tab ?? s.editorTab })),
    setNotice: (notice) => set({ notice }),
    setParam: (id, key, v) => get().edit((d) => { const n = d.nodes.find((x) => x.id === id); if (n) n.params[key] = v; }),
    addNode: (t, x, y) => { let id = ''; get().edit((d) => { id = newNode(d, t, x, y).id; }); set({ selected: { kind: 'node', id } }); },
    removeNodes: (ids) => { if (!ids.length) return; get().edit((d) => { d.nodes = d.nodes.filter((n) => !ids.includes(n.id)); d.edges = d.edges.filter((e) => !ids.includes(e.source) && !ids.includes(e.target)); }); set({ selected: null }); },
    removeEdges: (ids) => { if (!ids.some((i) => get().fs.edges.some((e) => e.id === i))) return; get().edit((d) => { d.edges = d.edges.filter((e) => !ids.includes(e.id)); }); set({ selected: null }); },
    moveNodes: (moves) => {
      const next = structuredClone(get().fs);
      for (const m of moves) { const n = next.nodes.find((x) => x.id === m.id); if (n) n.position = { x: m.x, y: m.y }; }
      set({ fs: next }); commit(next, false);
    },
    connect: (e) => get().edit((d) => link(d, e)),
    play: async () => {
      const d = get().dyn;
      if (!d) { await start('permanent', true); if (get().dyn && !get().dyn!.units.length) set({ notice: { text: 'Aucun équipement de ce procédé n\'a de modèle dynamique : il reste en régime permanent.' } }); return; }
      if (d.playing) return;
      set({ dyn: { ...d, playing: true } }); void loop(++token);
    },
    pause: () => set((s) => ({ dyn: s.dyn && { ...s.dyn, playing: false } })),
    restart: (mode) => start(mode ?? get().dyn?.mode ?? 'permanent', get().dyn?.playing ?? false),
    stopDyn: () => { halt(); schedule(0); },
    setSpeed: (speed) => set((s) => ({ dyn: s.dyn && { ...s.dyn, speed } })),
    settle: () => new Promise((ok) => { waiters.push(ok); schedule(0); }),
    injectTracer: async (nodeId, moles) => {
      const rtd = await engine.runRtdPulse(get().fs), sel: Selection = nodeId ? { kind: 'node', id: nodeId } : get().selected, id = sel?.kind === 'node' && rtd.some((r) => r.nodeId === sel.id) ? sel.id : undefined;
      if (!rtd.length) { set({ notice: { text: 'Aucun équipement de ce procédé n\'a de distribution des temps de séjour calculable.', error: true } }); return; }
      set({ rtd, rtdShow: null });
      if (id) set({ rtdShow: id });
      if (!get().dyn) await start('permanent', false);
      const done = await engine.dynInject(id, moles);
      if (done.length) { const tau = rtd.find((r) => done.includes(r.nodeId))?.tau ?? 1, speed = SPEEDS.filter((v) => v <= tau / 6).pop() ?? 1; set((s) => ({ dyn: s.dyn && { ...s.dyn, tInj: s.result?.time ?? 0, speed: s.dyn.playing ? s.dyn.speed : speed } })); await get().play(); }
      else if (!get().dyn?.units.length) halt();
    },
    setChemistry: (compounds, reactions) => get().edit((d) => { d.compounds = compounds; d.reactions = reactions; }),
  };
});
export const compName = (fs: Flowsheet, id: string) => fs.compounds.find((c) => c.id === id)?.name ?? id;
