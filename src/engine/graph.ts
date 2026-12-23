/** Analyse du graphe : composantes fortement connexes (Tarjan), courants de déchirure, ordre de calcul. */
import type { ProcessEdge, ProcessNode } from './schema';

export function tarjan(nodes: string[], edges: ProcessEdge[]): string[][] {
  const adj = new Map<string, string[]>(nodes.map((n) => [n, []]));
  for (const e of edges) adj.get(e.source)?.push(e.target);
  const index = new Map<string, number>(), low = new Map<string, number>(), on = new Set<string>(), stack: string[] = [], out: string[][] = [];
  let k = 0;
  const visit = (v: string) => {
    index.set(v, k); low.set(v, k); k++;
    stack.push(v); on.add(v);
    for (const w of adj.get(v) ?? []) {
      if (!index.has(w)) { visit(w); low.set(v, Math.min(low.get(v)!, low.get(w)!)); }
      else if (on.has(w)) low.set(v, Math.min(low.get(v)!, index.get(w)!));
    }
    if (low.get(v) === index.get(v)) {
      const comp: string[] = [];
      let w: string;
      do { w = stack.pop()!; on.delete(w); comp.push(w); } while (w !== v);
      out.push(comp);
    }
  };
  for (const n of nodes) if (!index.has(n)) visit(n);
  return out.reverse();
}

export interface Plan { order: string[]; tears: ProcessEdge[]; cycles: string[][] }

/** Déchirure : arcs arrière d'un DFS lancé depuis les nœuds alimentés de l'extérieur du cycle. */
export function buildPlan(nodes: ProcessNode[], edges: ProcessEdge[]): Plan {
  const ids = nodes.map((n) => n.id), comps = tarjan(ids, edges);
  const cycles = comps.filter((c) => c.length > 1 || edges.some((e) => e.source === c[0] && e.target === c[0]));
  const tears: ProcessEdge[] = [];
  for (const c of cycles) {
    const set = new Set(c), inner = edges.filter((e) => set.has(e.source) && set.has(e.target));
    const fed = c.filter((n) => edges.some((e) => e.target === n && !set.has(e.source)));
    let best: ProcessEdge[] | null = null;
    // On garde le point de départ qui ouvre le moins de courants
    for (const start of fed.length ? fed : c) {
      const state = new Map<string, 1 | 2>(), back: ProcessEdge[] = [];
      const dfs = (v: string) => {
        state.set(v, 1);
        for (const e of inner) if (e.source === v) { const s = state.get(e.target); if (s === 1) back.push(e); else if (!s) dfs(e.target); }
        state.set(v, 2);
      };
      dfs(start);
      for (const n of c) if (!state.has(n)) dfs(n);
      if (!best || back.length < best.length) best = back;
    }
    tears.push(...(best ?? []));
  }
  const cut = new Set(tears.map((e) => e.id)), rest = edges.filter((e) => !cut.has(e.id));
  const deg = new Map(ids.map((i) => [i, 0]));
  for (const e of rest) deg.set(e.target, (deg.get(e.target) ?? 0) + 1);
  const queue = ids.filter((i) => deg.get(i) === 0), order: string[] = [];
  while (queue.length) {
    const v = queue.shift()!;
    order.push(v);
    for (const e of rest) if (e.source === v) { const d = deg.get(e.target)! - 1; deg.set(e.target, d); if (d === 0) queue.push(e.target); }
  }
  return { order, tears, cycles };
}
