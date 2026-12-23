/** Solveur stationnaire séquentiel-modulaire : Tarjan, déchirure, substitution puis Wegstein borné. */
import type { DiagnosticAlert, Flowsheet, NodeResult, SimulationResult, StreamState } from './schema';
import { buildContext, evaluate, globalBalance, links } from './flowsheet';
import { buildPlan } from './graph';
import { unitModel } from './units';
import { alert, type UnitContext } from './units/base';

export interface SteadyOptions { maxIter?: number; tol?: number; /** Reprise à partir d'une solution précédente */ guess?: Record<string, StreamState> }

export function solveSteady(fs: Flowsheet, opts: SteadyOptions = {}, given?: UnitContext): SimulationResult {
  const { maxIter = 400, tol = 1e-10 } = opts;
  const ctx = given ?? buildContext(fs), { th } = ctx, nc = th.n;
  const plan = buildPlan(fs.nodes, fs.edges), link = links(fs, ctx), byId = new Map(fs.nodes.map((n) => [n.id, n]));
  const streams: Record<string, StreamState> = {}, nodes: Record<string, NodeResult> = {};

  const sweep = () => {
    for (const id of plan.order) {
      const node = byId.get(id)!, model = unitModel(node.type), inp = link.inlets(id, streams);
      const r = evaluate(node, model, inp, ctx, (p) => model.solve(inp, p, ctx));
      nodes[id] = r;
      for (const e of fs.edges) if (e.source === id && !tearIds.has(e.id)) streams[e.id] = r.outlets[e.sourcePort] ?? th.empty();
    }
  };
  const tearIds = new Set(plan.tears.map((e) => e.id));

  // Variables de déchirure : débits molaires et enthalpie molaire
  const pack = (s: StreamState) => { const F = s.n.reduce((a, b) => a + b, 0); return [...s.n, F > 0 ? s.H / F : 0]; };
  const unpack = (x: number[], P: number, T: number) => { const n = x.slice(0, nc).map((v) => Math.max(0, v)), F = n.reduce((a, b) => a + b, 0); return th.streamPH(n, x[nc] * F, P, T); };
  for (const e of plan.tears) streams[e.id] = opts.guess?.[e.id]?.n.length === nc ? opts.guess[e.id] : th.empty();

  let it = 0, res = Infinity, converged = plan.tears.length === 0, qMin = -5;
  const prev = new Map<string, { x: number[]; g: number[] }>();
  let history: number[][] = [], best = Infinity;
  sweep();
  while (!converged && it < maxIter) {
    it++;
    const Fin = Math.max(1e-12, fs.nodes.filter((n) => n.type === 'feed').reduce((a, n) => a + (nodes[n.id]?.outlets.out.n.reduce((x, y) => x + y, 0) ?? 0), 0));
    res = 0;
    const next: [string, StreamState][] = [];
    const accelerate = it > 4 && it % 3 === 0;
    for (const e of plan.tears) {
      const out = nodes[e.source].outlets[e.sourcePort] ?? th.empty(), x = pack(streams[e.id]), g = pack(out), F = Math.max(Fin, g.slice(0, nc).reduce((a, b) => a + b, 0));
      const hs = 1000 + Math.abs(g[nc]);
      for (let i = 0; i <= nc; i++) res = Math.max(res, Math.abs(g[i] - x[i]) / (i === nc ? hs : F));
      res = Math.max(res, Math.abs(out.P - streams[e.id].P) / (out.P + 1));
      const p = prev.get(e.id);
      let nx = g;
      if (accelerate && p) {
        nx = g.map((gi, i) => {
          const dx = x[i] - p.x[i];
          if (Math.abs(dx) < 1e-14 * F) return gi;
          const s = (gi - p.g[i]) / dx;
          // Pente >= 1 : accumulation sans issue, l'accélération n'a pas de sens
          const q = s >= 1 ? 0 : Math.min(0.5, Math.max(i === nc ? -3 : qMin, s / (s - 1)));
          return q * x[i] + (1 - q) * gi;
        });
      }
      prev.set(e.id, { x, g });
      next.push([e.id, unpack(nx, out.P, out.T)]);
    }
    history.push(plan.tears.flatMap((e) => pack(streams[e.id]).slice(0, nc)));
    if (history.length > 12) history = history.slice(-12);
    if (res < tol) { converged = true; break; }
    // Borne d'accélération adaptative : élargie tant que le résidu baisse, resserrée sinon
    if (accelerate) { if (res < best) { qMin = Math.max(-500, qMin * 2); best = res; } else qMin = Math.min(-1, qMin / 3); }
    for (const [id, s] of next) streams[id] = s;
    if (next.some(([, s]) => !Number.isFinite(s.H + s.m) || s.m > 1e6 * Fin)) break;
    sweep();
  }

  const alerts: DiagnosticAlert[] = [];
  const g = globalBalance(fs, nodes, streams);
  for (const [id, m] of Object.entries(link.missing)) alerts.push({ ...alert('attention', 'PORT_LIBRE', `${byId.get(id)?.name} : entrée non raccordée (${m.join(', ')}).`), nodeId: id });
  for (const [id, p] of Object.entries(g.free)) alerts.push({ ...alert('info', 'SORTIE_LIBRE', `${byId.get(id)?.name} : sortie non raccordée (${p.join(', ')}), comptée comme quittant le procédé.`), nodeId: id });
  if (!converged) alerts.push(...accumulation(fs, ctx, nodes, streams, history), alert('critique', 'NON_CONVERGE', `Le recyclage n'a pas convergé après ${it} itérations (résidu ${res.toExponential(1)}).`));
  for (const n of fs.nodes) alerts.push(...(nodes[n.id]?.alerts ?? []));
  for (const e of plan.tears) {
    const k = streams[e.id].m / Math.max(g.massIn, 1e-12);
    if (converged && k > 20) alerts.push({ ...alert('attention', 'RECYCLAGE', `Débit recyclé ${k.toFixed(0)} fois supérieur à l'alimentation : purge insuffisante ou séparation trop faible.`), nodeId: e.source });
  }
  const { free: _free, ...balance } = g;
  return { compIds: th.ids, streams, nodes, converged, iterations: it, residual: plan.tears.length ? res : 0, tearEdges: [...tearIds], cycles: plan.cycles, balance, alerts };
}

/** Composé alimenté, non consommé, sans sortie et dont le débit de recyclage croît sans fin. */
function accumulation(fs: Flowsheet, { th, rx }: UnitContext, nodes: Record<string, NodeResult>, streams: Record<string, StreamState>, hist: number[][]): DiagnosticAlert[] {
  const inp = th.zeros(), out = th.zeros();
  for (const n of fs.nodes) {
    if (n.type === 'feed') nodes[n.id].outlets.out.n.forEach((v, i) => { inp[i] += v; });
    if (n.type === 'product') { const e = fs.edges.find((x) => x.target === n.id); if (e) streams[e.id]?.n.forEach((v, i) => { out[i] += v; }); }
  }
  if (hist.length < 3) return [];
  const a = hist[hist.length - 3], b = hist[hist.length - 1], list: DiagnosticAlert[] = [];
  for (let i = 0; i < th.n; i++) {
    let growth = 0;
    for (let k = i; k < b.length; k += th.n) growth += b[k] - a[k];
    if (inp[i] > 0 && growth > 0 && out[i] < 0.9 * inp[i] && !rx.some((r) => r.nu[i] < 0))
      list.push(alert('critique', 'ACCUMULATION', `Accumulation de « ${th.comps[i].name} » dans la boucle : il entre ${inp[i].toPrecision(3)} mol/s et n'en ressort que ${out[i].toPrecision(3)}. Ajoutez ou ouvrez une purge.`));
  }
  return list;
}
