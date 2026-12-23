/** Évaluation d'une unité et bilans indépendants, communs aux solveurs stationnaire et dynamique. */
import type { DiagnosticAlert, Flowsheet, NodeResult, ProcessNode, SimulationResult, StreamState, UnitResult } from './schema';
import { compileReaction } from './kinetics';
import { Thermo } from './thermo';
import { alert, defaults, recP, result, type Inlets, type UnitContext, type UnitModel } from './units/base';
import { unitModel } from './units';

export const fullParams = (node: ProcessNode) => ({ ...defaults(unitModel(node.type)), ...node.params });

/** Restreint le calcul aux composés utiles : alimentés, ou engagés dans une réaction. */
export function buildContext(fs: Flowsheet, extra: string[] = []): UnitContext {
  const used = new Set<string>(extra);
  for (const n of fs.nodes) if (n.type === 'feed') for (const [id, v] of Object.entries(recP(fullParams(n), 'flows'))) if (v > 0) used.add(id);
  // Une réaction n'est retenue que si tous ses réactifs peuvent exister
  let grew = true;
  const active = new Set<string>();
  while (grew) {
    grew = false;
    for (const r of fs.reactions) {
      if (active.has(r.id)) continue;
      const st = Object.entries(r.stoich), rev = r.kinetics.type === 'puissance' && r.kinetics.reversible;
      const ok = st.filter(([, v]) => v < 0).every(([id]) => used.has(id)) || (rev && st.filter(([, v]) => v > 0).every(([id]) => used.has(id)));
      if (ok) { active.add(r.id); st.forEach(([id]) => used.add(id)); grew = true; }
    }
  }
  const th = new Thermo(fs.compounds.filter((c) => used.has(c.id)), fs.thermo);
  return { th, rx: fs.reactions.filter((r) => active.has(r.id)).map((r) => compileReaction(r, th)) };
}

/** Bilans matière et énergie recalculés à partir des seuls courants et des échanges déclarés. */
export function audit(inp: Inlets, r: UnitResult): { errM: number; errH: number } {
  let mi = 0, mo = 0, hi = 0, ho = 0, scale = 0;
  for (const s of Object.values(inp)) { mi += s.m; hi += s.H; scale += Math.abs(s.H); }
  for (const s of Object.values(r.outlets)) { mo += s.m; ho += s.H; scale += Math.abs(s.H); }
  scale = Math.max(scale + Math.abs(r.Q) + Math.abs(r.W) + Math.abs(r.Qr), mi * 1000, 1e-9);
  return { errM: Math.abs(mi - mo - (r.accM ?? 0)) / Math.max(mi, mo, 1e-12), errH: Math.abs(hi + r.Q + r.W + r.Qr - ho - (r.accH ?? 0)) / scale };
}

export function evaluate(node: ProcessNode, model: UnitModel, inp: Inlets, ctx: UnitContext, run: (p: ReturnType<typeof fullParams>) => UnitResult): NodeResult {
  const P0 = Object.values(inp).find((s) => s.m > 0)?.P;
  const idle = (a: DiagnosticAlert) => {
    const outlets: Record<string, StreamState> = {};
    for (const p of model.ports) if (p.dir === 'out') outlets[p.id] = ctx.th.empty(P0);
    return { ...result(outlets, { alerts: [a] }), errM: 0, errH: 0 };
  };
  const ins = model.ports.filter((p) => p.dir === 'in');
  let res: NodeResult;
  if (ins.length && !Object.values(inp).some((s) => s.m > 0)) res = idle(alert('info', 'ARRET', 'Aucun débit ne traverse cet équipement.'));
  else {
    try {
      const r = run(fullParams(node));
      if (Object.values(r.outlets).some((s) => !Number.isFinite(s.H + s.T + s.m))) throw new Error('valeurs non finies');
      res = { ...r, ...(node.type === 'feed' || node.type === 'product' ? { errM: 0, errH: 0 } : audit(inp, r)) };
    } catch (e) {
      res = idle(alert('critique', 'ERREUR', `Calcul impossible : ${e instanceof Error ? e.message : String(e)}`));
      res.errM = 1;
    }
  }
  res.alerts = res.alerts.map((a) => ({ ...a, nodeId: node.id }));
  return res;
}

export interface Links { inlets: (id: string, streams: Record<string, StreamState>) => Inlets; missing: Record<string, string[]> }
export function links(fs: Flowsheet, ctx: UnitContext): Links {
  const map = new Map(fs.nodes.map((n) => [n.id, unitModel(n.type).ports.filter((p) => p.dir === 'in').map((p) => ({ p, e: fs.edges.find((e) => e.target === n.id && e.targetPort === p.id) }))]));
  const missing: Record<string, string[]> = {};
  for (const [id, l] of map) { const m = l.filter((x) => x.p.required && !x.e).map((x) => x.p.label); if (m.length) missing[id] = m; }
  return {
    missing,
    inlets: (id, streams) => {
      const out: Inlets = {};
      for (const { p, e } of map.get(id) ?? []) out[p.id] = (e && streams[e.id]) || ctx.th.empty();
      return out;
    },
  };
}

/** Bilan global : alimentations contre sorties, y compris les ports laissés libres. */
export function globalBalance(fs: Flowsheet, nodes: Record<string, NodeResult>, streams: Record<string, StreamState>): SimulationResult['balance'] & { free: Record<string, string[]> } {
  let mi = 0, mo = 0, dH = 0, scale = 0, accM = 0;
  const free: Record<string, string[]> = {};
  for (const n of fs.nodes) {
    const r = nodes[n.id];
    if (!r) continue;
    if (n.type === 'feed') {
      const s = r.outlets.out, used = fs.edges.some((e) => e.source === n.id);
      if (used) { mi += s.m; dH += s.H; scale += Math.abs(s.H); }
      continue;
    }
    if (n.type === 'product') { const e = fs.edges.find((x) => x.target === n.id), s = e && streams[e.id]; if (s) { mo += s.m; dH -= s.H; scale += Math.abs(s.H); } continue; }
    dH += r.Q + r.W + r.Qr - (r.accH ?? 0); scale += Math.abs(r.Q) + Math.abs(r.W) + Math.abs(r.Qr); accM += r.accM ?? 0;
    for (const [port, s] of Object.entries(r.outlets)) if (!fs.edges.some((e) => e.source === n.id && e.sourcePort === port)) {
      mo += s.m; dH -= s.H; scale += Math.abs(s.H);
      if (s.m > 0) (free[n.id] ??= []).push(port);
    }
  }
  return { massIn: mi, massOut: mo, errM: Math.abs(mi - mo - accM) / Math.max(mi, mo, 1e-12), errH: Math.abs(dH) / Math.max(scale, mi * 1000, 1e-9), free };
}
