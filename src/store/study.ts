/** Outils d'étude : balayage d'un réglage, recherche d'un objectif, comparaison de deux versions. Tout est calculé en régime permanent, sur des copies. */
import { create } from 'zustand';
import type { Flowsheet, SimulationResult } from '../engine/schema';
import { outputs, read, type Output } from '../study/outputs';
import { applyTo, isWhole, showValue, valueOf, variables, withValue, type Target } from '../study/params';
import { defaultRange, grid, seek, sweep, type Point, type Range, type Search } from '../study/sweep';
import { engine } from './engine';
import { useApp } from './index';

export type StudyTab = 'varier' | 'objectif' | 'comparer';
export interface Version { id: string; name: string; fs: Flowsheet; projectId: string | null; presetId: string | null }
export const POINTS = [11, 21, 41];

interface StudyState {
  open: boolean; tab: StudyTab;
  /** Résultat permanent du procédé affiché : sert à lister les grandeurs */
  base: { fs: Flowsheet; r: SimulationResult } | null;
  nodeId: string | null; key: string | null;
  range: Range | null; wide: Range | null; count: number;
  /** Grandeurs tracées */
  outs: string[];
  points: Point[]; total: number; running: boolean; error: string | null;
  /** Point examiné sous les courbes */
  at: number | null;
  goalOut: string | null; goal: number | null;
  search: { s: Search; sig: string; goal: number; out: Output } | null;
  versions: Version[];
  /** Remplit la fenêtre sans l'ouvrir ; la prochaine ouverture garde ces choix */
  prepare: (p: Partial<Pick<StudyState, 'tab' | 'nodeId' | 'key' | 'range' | 'wide' | 'outs' | 'goalOut' | 'goal' | 'search' | 'base'>>) => void;
  show: (tab?: StudyTab) => Promise<void>;
  close: () => void;
  setTab: (t: StudyTab) => void;
  /** Recalcule la base si le procédé a changé, et garde des choix valables */
  refresh: () => Promise<void>;
  choose: (nodeId: string, key?: string) => void;
  setRange: (r: Range, wide?: boolean) => void;
  setCount: (n: number) => void;
  setOuts: (o: string[]) => void;
  setAt: (i: number | null) => void;
  setGoal: (g: { out?: string; value?: number }) => void;
  run: () => Promise<void>;
  find: () => Promise<void>;
  stop: () => void;
  /** Applique une valeur au procédé affiché ; annulable */
  use: (v: number) => void;
  keep: () => void;
  restore: (v: Version) => void;
}
const app = () => useApp.getState();
export const targetOf = (fs: Flowsheet, nodeId: string | null, key: string | null): Target | undefined => { const n = fs.nodes.find((x) => x.id === nodeId); return n && variables(fs, n).find((t) => t.key === key); };
/** Empreinte de tout ce qui influe sur une étude, sauf la valeur du réglage étudié */
export function signature(fs: Flowsheet, nodeId: string | null, key: string | null): string {
  const t = targetOf(fs, nodeId, key), f = t && nodeId ? withValue(fs, nodeId, t, 1) : fs;
  return JSON.stringify([key, nodeId, f.compounds, f.reactions, f.thermo, f.edges, f.nodes.map((n) => [n.id, n.type, n.params])], (_, v: unknown) => (typeof v === 'number' ? Number(v.toPrecision(9)) : v));
}
const solve = (fs: Flowsheet) => engine.solveScenario(fs);
const text = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** Équipement étudié par défaut : le sélectionné, sinon le premier qui transforme quelque chose */
function firstNode(fs: Flowsheet): string | null {
  const sel = app().selected, ok = fs.nodes.filter((n) => variables(fs, n).length > 0);
  return (ok.find((n) => sel?.kind === 'node' && n.id === sel.id) ?? ok.find((n) => !['feed', 'mixer', 'splitter', 'valve', 'pump_compressor'].includes(n.type)) ?? ok[0])?.id ?? null;
}

export const useStudy = create<StudyState>()((set, get) => {
  let token = 0, based = 0, ready = false;
  const select = (fs: Flowsheet, nodeId: string | null, key: string | null) => {
    const n = fs.nodes.find((x) => x.id === nodeId), list = n ? variables(fs, n) : [], t = list.find((x) => x.key === key) ?? list[0];
    return n && t ? { nodeId: n.id, key: t.key, range: defaultRange(t, valueOf(n, t)), wide: defaultRange(t, valueOf(n, t), true) } : { nodeId: null, key: null, range: null, wide: null };
  };
  /** Grandeurs par défaut : celles de l'équipement réglé, sinon du premier équipement qui en a */
  const defaults = (list: Output[], nodeId: string | null) => { const own = list.filter((o) => o.nodeId === nodeId && o.id.includes('|r|')), any = list.filter((o) => o.id.includes('|r|')), first = any.find((o) => /Conversion|Pureté/.test(o.label)) ?? any[0]; return (own.length ? own : any.filter((o) => o.nodeId === first?.nodeId)).slice(0, 2).map((o) => o.id); };
  const clear = { points: [], at: null, search: null, error: null };
  return {
    open: false, tab: 'varier', base: null, nodeId: null, key: null, range: null, wide: null, count: 21, outs: [], points: [], total: 0, running: false, error: null, at: null, goalOut: null, goal: null, search: null, versions: [],

    prepare: ({ nodeId = null, key = null, ...p }) => { get().stop(); ready = true; set({ ...select(app().fs, nodeId, key), ...clear, ...p }); },
    show: async (tab) => {
      const s = get(), sel = app().selected, fs = app().fs;
      if (!ready && !s.open && sel?.kind === 'node' && sel.id !== s.nodeId && fs.nodes.some((n) => n.id === sel.id && variables(fs, n).length)) set({ ...select(fs, sel.id, null), ...clear, outs: [], goalOut: null, goal: null });
      ready = false;
      set((q) => ({ open: true, tab: tab ?? q.tab }));
      await get().refresh();
    },
    close: () => { get().stop(); set({ open: false }); },
    setTab: (tab) => { get().stop(); set({ tab }); },
    refresh: async () => {
      const fs = app().fs, me = ++based;
      try {
        const old = get().base, r = old && JSON.stringify(old.fs) === JSON.stringify(fs) ? old.r : await solve(fs);
        if (me !== based) return;
        const s = get(), list = outputs(fs, r), has = (id: string | null) => list.some((o) => o.id === id), valid = !!targetOf(fs, s.nodeId, s.key) && !!s.range, choice = valid ? null : select(fs, fs.nodes.some((n) => n.id === s.nodeId) ? s.nodeId : firstNode(fs), s.key), nodeId = choice ? choice.nodeId : s.nodeId;
        const outs = s.outs.filter(has), pick = outs.length ? outs : defaults(list, nodeId), goalOut = has(s.goalOut) ? s.goalOut : (pick[0] ?? null);
        set({ base: { fs, r }, ...choice, outs: pick, goalOut, goal: goalOut === s.goalOut && s.goal !== null ? s.goal : goalOut ? read(fs, r, goalOut) : null, error: null, ...(s.search && s.search.sig !== signature(fs, nodeId, choice ? choice.key : s.key) ? { search: null } : {}) });
      } catch (e) { if (me === based) set({ error: text(e) }); }
    },
    choose: (nodeId, key) => { get().stop(); const b = get().base; set({ ...select(app().fs, nodeId, key ?? null), ...clear }); if (b && !get().outs.some((o) => o.startsWith(`${nodeId}|`)) && !key) { const outs = defaults(outputs(b.fs, b.r), nodeId); set({ outs, goalOut: outs[0] ?? null, goal: outs[0] ? read(b.fs, b.r, outs[0]) : null }); } },
    setRange: (r, wide) => { get().stop(); set(wide ? { wide: r, search: null } : { range: r, points: [], at: null }); },
    setCount: (count) => { get().stop(); set({ count, points: [], at: null }); },
    setOuts: (outs) => set({ outs }),
    setAt: (at) => set({ at }),
    setGoal: ({ out, value }) => { const b = get().base; get().stop(); set({ search: null, ...(out ? { goalOut: out, goal: b ? read(b.fs, b.r, out) : null } : {}), ...(value !== undefined ? { goal: value } : {}) }); },
    run: async () => {
      const { nodeId, key, range, count } = get(), fs = app().fs, t = targetOf(fs, nodeId, key), me = ++token;
      if (!t || !nodeId || !range || !(range.max > range.min)) return;
      const xs = grid(range, count, isWhole(t));
      set({ points: [], total: xs.length, running: true, error: null });
      try { await sweep(fs, nodeId, t, xs, solve, (points) => { if (me === token) set({ points }); }, () => me !== token); }
      catch (e) { if (me === token) set({ error: text(e) }); }
      if (me === token) set((s) => ({ running: false, at: s.at !== null && s.at < s.points.length ? s.at : null }));
    },
    find: async () => {
      const { nodeId, key, wide, goal, goalOut, base } = get(), fs = app().fs, t = targetOf(fs, nodeId, key), out = base && outputs(base.fs, base.r).find((o) => o.id === goalOut), me = ++token;
      if (!t || !nodeId || !wide || !out || goal === null || !Number.isFinite(goal) || !(wide.max > wide.min)) return;
      set({ search: null, running: true, total: 0, error: null });
      try { const s = await seek(fs, nodeId, t, out.id, goal, wide, solve, (total) => { if (me === token) set({ total }); }, () => me !== token); if (me === token) set({ search: { s, sig: signature(fs, nodeId, key), goal, out } }); }
      catch (e) { if (me === token) set({ error: text(e) }); }
      if (me === token) set({ running: false });
    },
    stop: () => { token++; if (get().running) set({ running: false }); },
    use: (v) => {
      const { nodeId, key } = get(), t = targetOf(app().fs, nodeId, key), node = app().fs.nodes.find((n) => n.id === nodeId);
      if (!t || !node) return;
      app().edit((d) => { const n = d.nodes.find((x) => x.id === nodeId); if (n) applyTo(n, t, v); });
      app().setNotice({ text: `${node.name} : « ${t.label} » réglé à ${showValue(t, v)}.` });
    },
    keep: () => {
      const { fs, projectId, presetId } = app(), now = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(Date.now());
      set((s) => ({ versions: [...s.versions.slice(-7), { id: `v${Date.now().toString(36)}${s.versions.length}`, name: `${fs.name}, à ${now}`, fs: structuredClone(fs), projectId, presetId }] }));
    },
    restore: (v) => {
      // Une version ne se remet que dans le procédé d'où elle vient
      if (v.projectId !== app().projectId || v.presetId !== app().presetId) return;
      app().edit((d) => { Object.assign(d, structuredClone(v.fs)); });
      app().setNotice({ text: 'Version remise en place. « Annuler » permet de revenir en arrière.' });
    },
  };
});
